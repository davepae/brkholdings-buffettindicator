"""Per-stock trailing P/E from SEC XBRL EPS and FMP prices.

- EPS: diluted EPS (basic as fallback) from 10-Q/10-K facts. Q4 is derived as the
  fiscal year minus Q1-Q3. TTM = sum of four consecutive quarters.
- Each EPS fact is on the share basis of its filing date, so it is divided by the
  cumulative ratio of splits *after that filing* to match FMP's split-adjusted prices.
- Each TTM value applies from its filing date (when the market learned it).
"""

from datetime import date, timedelta

import polars as pl

from . import data
from .sources import fmp, sec

EPS_CONCEPTS = ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic"]


class FundamentalsError(RuntimeError):
    pass


def _ticker_ciks() -> pl.DataFrame:
    def fetch():
        m = sec.company_tickers()
        return pl.DataFrame({"ticker": list(m), "cik": list(m.values())})

    return data.cached_frame("sec_tickers", fetch, 24 * 7)


def cik_for(symbol: str) -> int:
    t = _ticker_ciks()
    for cand in (symbol, symbol.replace(".", "-"), symbol.replace("-", ".")):
        hit = t.filter(pl.col("ticker") == cand)
        if hit.height:
            return int(hit["cik"][0])
    raise FundamentalsError(f"No SEC filer found for {symbol}")


def _d(s: str) -> date:
    return date.fromisoformat(s)


def _split_factor(splits: list[dict], after: str) -> float:
    f = 1.0
    for s in splits:
        if s["date"] > after and s.get("denominator"):
            f *= s["numerator"] / s["denominator"]
    return f


def quarterly_eps(facts: dict, splits: list[dict]) -> list[dict]:
    """[{start, end, filed, eps}] quarterly EPS on today's share basis, with derived Q4s."""
    gaap = facts.get("facts", {}).get("us-gaap", {})
    arr = next((gaap[c]["units"].get("USD/shares") for c in EPS_CONCEPTS if c in gaap), None)
    if not arr:
        raise FundamentalsError("No EPS facts in SEC filings")
    q: dict[tuple[str, str], dict] = {}
    fy: dict[tuple[str, str], dict] = {}
    for x in arr:
        if "start" not in x or x.get("form") not in ("10-Q", "10-K", "10-Q/A", "10-K/A"):
            continue
        days = (_d(x["end"]) - _d(x["start"])).days
        target = q if 80 <= days <= 100 else fy if 350 <= days <= 380 else None
        if target is None:
            continue
        key = (x["start"], x["end"])
        eps = x["val"] / _split_factor(splits, x["filed"])
        prev = target.get(key)
        if prev is None:
            target[key] = {"start": x["start"], "end": x["end"], "filed": x["filed"],
                           "latest": x["filed"], "eps": eps}
        else:
            # Value: latest restatement. Known-from date: first time it was filed.
            prev["filed"] = min(prev["filed"], x["filed"])
            if x["filed"] > prev["latest"]:
                prev["latest"], prev["eps"] = x["filed"], eps
    quarters = list(q.values())
    for (fs, fe), f in fy.items():
        inside = [v for v in quarters if v["start"] >= fs and v["end"] <= fe]
        if len(inside) == 3 and not any(v["end"] == fe for v in inside):
            q4_start = (max(_d(v["end"]) for v in inside) + timedelta(days=1)).isoformat()
            quarters.append({"start": q4_start, "end": fe, "filed": f["filed"],
                             "eps": f["eps"] - sum(v["eps"] for v in inside)})
    quarters.sort(key=lambda v: v["end"])
    # Keep one quarter per end date.
    dedup: dict[str, dict] = {}
    for v in quarters:
        dedup[v["end"]] = v
    return sorted(dedup.values(), key=lambda v: v["end"])


def ttm_eps(quarters: list[dict]) -> pl.DataFrame:
    rows = []
    for i in range(3, len(quarters)):
        window = quarters[i - 3: i + 1]
        contiguous = all(
            abs((_d(window[k + 1]["start"]) - _d(window[k]["end"])).days) <= 10 for k in range(3)
        )
        if not contiguous:
            continue
        rows.append({
            "end": _d(window[-1]["end"]),
            "filed": _d(max(v["filed"] for v in window)),
            "eps": sum(v["eps"] for v in window),
        })
    if not rows:
        raise FundamentalsError("Not enough quarterly EPS history")
    return pl.DataFrame(rows).sort("filed")


def pe_series(symbol: str) -> pl.DataFrame:
    """Daily trailing P/E (date, value); null where TTM EPS <= 0."""
    sym = symbol.upper()

    def fetch():
        facts = sec.companyfacts(cik_for(sym))
        try:
            splits = fmp._get("splits", symbol=sym.replace(".", "-"))
        except fmp.FMPError:
            splits = []
        return ttm_eps(quarterly_eps(facts, splits))

    eps = data.cached_frame(f"eps_{sym.replace('.', '-')}", fetch, 24)
    px = fmp.daily_close_split_adjusted(sym.replace(".", "-"))
    df = px.join_asof(eps.select("filed", "eps"), left_on="date", right_on="filed", strategy="backward")
    return (
        df.drop_nulls("eps")
        .with_columns(
            pl.when(pl.col("eps") > 0).then(pl.col("value") / pl.col("eps")).otherwise(None).alias("value")
        )
        .select("date", "value")
        .drop_nulls()
    )
