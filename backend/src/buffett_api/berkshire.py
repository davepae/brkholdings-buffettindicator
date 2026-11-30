"""Berkshire Hathaway: 13F portfolio, Form 4 trades, cash pile and buybacks (SEC EDGAR).

Everything is cached under data/ and filled incrementally: each filing is parsed once.
The first full load downloads ~10 years of filings, so it runs in the background.
"""

import logging
import re
import threading
from datetime import date, datetime

import httpx
import polars as pl

from .config import settings
from .sources import sec

log = logging.getLogger(__name__)

CIK = 1067983
YEARS = 10
status: dict = {"state": "idle", "step": "", "updated": None, "error": None}
_run_lock = threading.Lock()

BALANCE_CONCEPTS = {
    "cash": re.compile(r"us-gaap:CashAndCashEquivalentsAtCarryingValue"),
    "tbills": re.compile(r"brka:(ShortTermInvestmentsIn)?USTreasuryBills"),
    "assets": re.compile(r"us-gaap:Assets"),
    "equities": re.compile(r"us-gaap:(EquitySecuritiesFvNi|AvailableForSaleSecuritiesEquitySecurities)"),
}


def _path(name: str):
    return settings.data_dir / f"brk_{name}.parquet"


def _load(name: str) -> pl.DataFrame | None:
    p = _path(name)
    return pl.read_parquet(p) if p.exists() else None


def _save(name: str, df: pl.DataFrame) -> None:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    df.write_parquet(_path(name))


def _done(name: str) -> set[str]:
    df = _load(name)
    return set(df["accession"].unique().to_list()) if df is not None and df.height else set()


def _append(name: str, rows: list[dict], schema: dict) -> None:
    if not rows:
        return
    new = pl.DataFrame(rows, schema=schema)
    old = _load(name)
    _save(name, pl.concat([old, new]) if old is not None else new)


# ---- Balance sheet (cash, T-bills, assets) ---------------------------------------------

BAL_SCHEMA = {"accession": pl.Utf8, "report_date": pl.Utf8, "form": pl.Utf8,
              "cash": pl.Float64, "tbills": pl.Float64, "assets": pl.Float64, "equities": pl.Float64}


def _refresh_balance(filings: list[dict]) -> None:
    done = _done("balance")
    todo = [f for f in filings if f["form"] in ("10-Q", "10-K") and f["accessionNumber"] not in done]
    for i, f in enumerate(todo, 1):
        status["step"] = f"balance sheets {i}/{len(todo)}"
        try:
            files = sec.filing_files(CIK, f["accessionNumber"])
            inst = sec.instance_file(files)
            if not inst:
                continue
            text = sec.filing_file(CIK, f["accessionNumber"], inst).decode("utf-8", "replace")
            v = sec.instance_values(text, BALANCE_CONCEPTS, f["reportDate"])
        except Exception:
            log.warning("balance parse failed for %s", f["accessionNumber"], exc_info=True)
            continue
        _append("balance", [{"accession": f["accessionNumber"], "report_date": f["reportDate"],
                             "form": f["form"], **{k: v.get(k) for k in BALANCE_CONCEPTS}}], BAL_SCHEMA)


# ---- 13F holdings ------------------------------------------------------------------------

F13_SCHEMA = {"accession": pl.Utf8, "report_date": pl.Utf8, "filing_date": pl.Utf8, "amendment": pl.Utf8,
              "issuer": pl.Utf8, "title": pl.Utf8, "cusip": pl.Utf8, "value": pl.Float64,
              "shares": pl.Float64, "share_type": pl.Utf8, "put_call": pl.Utf8}


def _refresh_13f(filings: list[dict]) -> None:
    done = _done("13f")
    todo = [f for f in filings if f["form"] in ("13F-HR", "13F-HR/A") and f["accessionNumber"] not in done]
    for i, f in enumerate(todo, 1):
        status["step"] = f"13F filings {i}/{len(todo)}"
        try:
            files = sec.filing_files(CIK, f["accessionNumber"])
            xmls = [x["name"] for x in files if x["name"].endswith(".xml")]
            amendment = ""
            if f["form"] == "13F-HR/A" and "primary_doc.xml" in xmls:
                doc = sec.filing_file(CIK, f["accessionNumber"], "primary_doc.xml").decode("utf-8", "replace")
                m = re.search(r"<amendmentType>([^<]+)</amendmentType>", doc)
                amendment = (m.group(1).strip().upper() if m else "RESTATEMENT")
            table = next((x for x in xmls if x != "primary_doc.xml"), None)
            rows = sec.parse_13f(sec.filing_file(CIK, f["accessionNumber"], table), f["filingDate"]) if table else []
        except Exception:
            log.warning("13F parse failed for %s", f["accessionNumber"], exc_info=True)
            continue
        base = {"accession": f["accessionNumber"], "report_date": f["reportDate"],
                "filing_date": f["filingDate"], "amendment": amendment}
        # Record the accession even if empty so it isn't refetched.
        _append("13f", [{**base, **r} for r in rows] or [{**base, "issuer": "", "title": "", "cusip": "",
                                                          "value": 0.0, "shares": 0.0, "share_type": "",
                                                          "put_call": ""}], F13_SCHEMA)


US_EXCH = {"US", "UN", "UW", "UQ", "UA", "UR", "UP", "UV"}
_SUFFIX_RE = re.compile(
    r"\b(INC|CORP|CORPORATION|CO|COMPANY|LTD|LIMITED|PLC|HLDGS?|HOLDINGS?|GROUP|NEW|DEL|THE|COM|CL [A-Z])\b"
)


def _norm(name: str) -> str:
    n = re.sub(r"[^A-Z0-9 ]", " ", name.upper())
    return re.sub(r"\s+", " ", _SUFFIX_RE.sub(" ", n)).strip()


def _figi(batch: list[str], us_only: bool) -> list[str]:
    jobs = [{"idType": "ID_CUSIP", "idValue": c, **({"exchCode": "US"} if us_only else {})} for c in batch]
    for _ in range(3):
        resp = httpx.post("https://api.openfigi.com/v3/mapping", json=jobs, timeout=30)
        if resp.status_code != 429:
            break
        threading.Event().wait(30)  # rate-limited: wait out the window
    resp.raise_for_status()
    out = []
    for res in resp.json():
        data = res.get("data") or []
        pick = next((d for d in data if d.get("exchCode") in US_EXCH), data[0] if data else None)
        out.append((pick or {}).get("ticker", "") or "")
    return out


def _refresh_cusip_map() -> None:
    """CUSIP -> ticker via OpenFIGI (US listing first, then any), then SEC name match."""
    f13 = _load("13f")
    if f13 is None:
        return
    known = _load("cusips")
    if known is not None and "tries" not in known.columns:
        known = known.with_columns(pl.lit(1, pl.Int64).alias("tries"))
    have = {r["cusip"]: r for r in known.iter_rows(named=True)} if known is not None else {}
    issuers = dict(zip(f13["cusip"].to_list(), f13["issuer"].to_list(), strict=True))
    todo = sorted(c for c in issuers if c and (c not in have or (not have[c]["ticker"] and have[c]["tries"] < 2)))
    if not todo:
        return
    found: dict[str, str] = {}
    for us_only in (True, False):
        pending = [c for c in todo if not found.get(c)]
        for i in range(0, len(pending), 10):  # 10 jobs/request, ~25 requests/minute without a key
            status["step"] = f"ticker lookup {i}/{len(pending)}"
            batch = pending[i:i + 10]
            try:
                for c, t in zip(batch, _figi(batch, us_only), strict=True):
                    if t:
                        found[c] = t
            except Exception:
                log.warning("OpenFIGI lookup failed", exc_info=True)
                break
            threading.Event().wait(2.5)
    missing = [c for c in todo if not found.get(c)]
    if missing:
        try:
            names = {}
            for t, title in sec.company_titles().items():
                names.setdefault(_norm(title), t)
            for c in missing:
                t = names.get(_norm(issuers[c]))
                if t:
                    found[c] = t
        except Exception:
            log.warning("SEC name match failed", exc_info=True)
    rows = [{"cusip": c, "ticker": found.get(c, ""), "name": issuers[c],
             "tries": (have[c]["tries"] + 1) if c in have else 1} for c in todo]
    new = pl.DataFrame(rows, schema={"cusip": pl.Utf8, "ticker": pl.Utf8, "name": pl.Utf8, "tries": pl.Int64})
    keep = known.filter(~pl.col("cusip").is_in(todo)) if known is not None else None
    _save("cusips", pl.concat([keep, new]) if keep is not None else new)


# ---- Form 4 ------------------------------------------------------------------------------

F4_SCHEMA = {"accession": pl.Utf8, "filing_date": pl.Utf8, "issuer_cik": pl.Utf8, "issuer_name": pl.Utf8,
             "issuer_symbol": pl.Utf8, "owner": pl.Utf8, "role": pl.Utf8, "security": pl.Utf8,
             "date": pl.Utf8, "code": pl.Utf8, "kind": pl.Utf8, "shares": pl.Float64,
             "price": pl.Float64, "acq_disp": pl.Utf8, "owned_after": pl.Float64}


def _role(o: dict) -> str:
    if o["officer"]:
        return o["officer_title"] or "Officer"
    if o["director"]:
        return "Director"
    if o["ten_pct"]:
        return "10% owner"
    return "Other"


def _refresh_form4(filings: list[dict]) -> None:
    done = _done("form4")
    todo = [f for f in filings if f["form"] == "4" and f["accessionNumber"] not in done]
    for i, f in enumerate(todo, 1):
        status["step"] = f"Form 4 filings {i}/{len(todo)}"
        name = f["primaryDocument"].split("/")[-1]  # strip the xsl rendering prefix
        try:
            doc = sec.parse_form4(sec.filing_file(CIK, f["accessionNumber"], name))
        except Exception:
            log.warning("Form 4 parse failed for %s", f["accessionNumber"], exc_info=True)
            doc = None
        base = {"accession": f["accessionNumber"], "filing_date": f["filingDate"]}
        rows = []
        if doc:
            # Joint filings list Buffett, Berkshire and subsidiaries; show the lead owner.
            owner = next((o for o in doc["owners"] if o["cik"].lstrip("0") == str(CIK)), doc["owners"][0])
            for t in doc["transactions"]:
                rows.append({**base, "issuer_cik": doc["issuer_cik"].lstrip("0"),
                             "issuer_name": doc["issuer_name"], "issuer_symbol": doc["issuer_symbol"],
                             "owner": owner["name"], "role": _role(owner), **{
                                 k: t[k] for k in ("security", "date", "code", "kind", "shares", "price",
                                                   "acq_disp", "owned_after")}})
        _append("form4", rows or [{**base, **{k: None for k in F4_SCHEMA if k not in base}}], F4_SCHEMA)


# ---- Buybacks (companyfacts) ---------------------------------------------------------------

def _refresh_buybacks() -> None:
    facts = sec.companyfacts(CIK)["facts"]["us-gaap"]
    arr = facts.get("PaymentsForRepurchaseOfCommonStock", {}).get("units", {}).get("USD", [])
    ytd: dict[tuple[str, str], float] = {}
    for x in arr:
        if "start" in x and x["form"] in ("10-Q", "10-K"):
            ytd[(x["start"], x["end"])] = x["val"]  # later filings overwrite
    rows = []
    by_start: dict[str, list[tuple[str, float]]] = {}
    for (start, end), v in ytd.items():
        by_start.setdefault(start, []).append((end, v))
    for start, items in by_start.items():
        items.sort()
        prev = 0.0
        for end, v in items:
            rows.append({"date": end, "buybacks": v - prev})
            prev = v
    if rows:
        df = pl.DataFrame(rows).unique("date", keep="last").sort("date")
        _save("buybacks", df)


# ---- Orchestration -------------------------------------------------------------------------

def refresh() -> None:
    if not settings.sec_user_agent:
        status.update(state="disabled", error="SEC_USER_AGENT not set")
        return
    if not _run_lock.acquire(blocking=False):
        return
    try:
        status.update(state="loading", error=None)
        cutoff = date(date.today().year - YEARS, 1, 1).isoformat()
        filings = [f for f in sec.submissions(CIK) if f["filingDate"] >= cutoff]
        status["step"] = "buybacks"
        _refresh_buybacks()
        _refresh_13f(filings)
        _refresh_cusip_map()
        _refresh_form4(filings)
        _refresh_balance(filings)
        status.update(state="ready", step="", updated=datetime.now().isoformat(timespec="seconds"))
    except Exception as e:
        log.warning("Berkshire refresh failed", exc_info=True)
        status.update(state="error", error=type(e).__name__)
    finally:
        _run_lock.release()


# ---- Read models for the API -----------------------------------------------------------------

def holdings_by_period() -> pl.DataFrame:
    """One row per (period, cusip, put_call) after applying amendments."""
    f13 = _load("13f")
    if f13 is None or f13.is_empty():
        return pl.DataFrame()
    f13 = f13.filter(pl.col("cusip") != "")
    parts = []
    for period in f13["report_date"].unique().to_list():
        p = f13.filter(pl.col("report_date") == period)
        restated = p.filter(pl.col("amendment") == "RESTATEMENT")
        base = (restated.filter(pl.col("filing_date") == restated["filing_date"].max())
                if restated.height else p.filter(pl.col("amendment") == ""))
        parts.append(pl.concat([base, p.filter(pl.col("amendment") == "NEW HOLDINGS")]))
    df = pl.concat(parts).group_by("report_date", "cusip", "put_call").agg(
        pl.col("issuer").first(), pl.col("title").first(), pl.col("value").sum(), pl.col("shares").sum(),
        (pl.col("amendment") == "NEW HOLDINGS").any().alias("late_disclosed"),
    )
    cus = _load("cusips")
    if cus is not None:
        df = df.join(cus.select("cusip", "ticker"), on="cusip", how="left")
    else:
        df = df.with_columns(pl.lit(None, pl.Utf8).alias("ticker"))
    return df.sort("report_date", "value", descending=[False, True])


def holdings(period: str | None) -> dict:
    df = holdings_by_period()
    if df.is_empty():
        return {"periods": [], "period": None, "rows": [], "exited": []}
    periods = sorted(df["report_date"].unique().to_list(), reverse=True)
    period = period if period in periods else periods[0]
    idx = periods.index(period)
    prev_period = periods[idx + 1] if idx + 1 < len(periods) else None
    cur = df.filter(pl.col("report_date") == period)
    total = cur["value"].sum()
    prev = df.filter(pl.col("report_date") == prev_period) if prev_period else pl.DataFrame()
    prev_shares = (
        {(r["cusip"], r["put_call"]): r["shares"] for r in prev.iter_rows(named=True)} if prev.height else {}
    )
    rows = []
    for r in cur.iter_rows(named=True):
        ps = prev_shares.get((r["cusip"], r["put_call"]))
        if prev_period is None:
            change, pct = "—", None
        elif ps is None:
            change, pct = "new", None
        elif abs(r["shares"] - ps) < 0.5:
            change, pct = "unchanged", 0.0
        else:
            pct = (r["shares"] / ps - 1) * 100
            change = "added" if pct > 0 else "reduced"
        rows.append({
            "issuer": r["issuer"], "ticker": r["ticker"] or "", "cusip": r["cusip"], "title": r["title"],
            "put_call": r["put_call"], "value": r["value"], "shares": r["shares"],
            "weight": r["value"] / total * 100 if total else 0, "change": change, "change_pct": pct,
            "late_disclosed": r["late_disclosed"],
        })
    exited = []
    if prev.height:
        cur_keys = {(r["cusip"], r["put_call"]) for r in cur.iter_rows(named=True)}
        for r in prev.iter_rows(named=True):
            if (r["cusip"], r["put_call"]) not in cur_keys:
                exited.append({"issuer": r["issuer"], "ticker": r["ticker"] or "", "prev_value": r["value"],
                               "prev_shares": r["shares"]})
    history = (
        df.group_by("report_date").agg(pl.col("value").sum(), pl.len().alias("positions")).sort("report_date")
    )
    return {
        "periods": periods, "period": period, "prev_period": prev_period, "total_value": total,
        "rows": rows, "exited": exited,
        "history": {"date": history["report_date"].to_list(), "value": history["value"].to_list(),
                    "positions": history["positions"].to_list()},
    }


def trades(scope: str) -> list[dict]:
    df = _load("form4")
    if df is None:
        return []
    df = df.drop_nulls("date")
    df = df.filter(pl.col("issuer_cik") == str(CIK)) if scope == "insiders" else df.filter(
        pl.col("issuer_cik") != str(CIK))
    df = df.sort(["date", "filing_date"], descending=True)
    return df.with_columns(
        (pl.col("shares") * pl.col("price")).alias("amount")
    ).drop("accession").head(500).to_dicts()


def balance() -> dict:
    bal = _load("balance")
    buy = _load("buybacks")
    out: dict = {"balance": None, "buybacks": None}
    if bal is not None and bal.height:
        b = bal.drop_nulls("assets").unique("report_date", keep="last").sort("report_date").with_columns(
            (pl.col("cash").fill_null(0) + pl.col("tbills").fill_null(0)).alias("cash_tbills"))
        b = b.with_columns((pl.col("cash_tbills") / pl.col("assets") * 100).alias("cash_pct"))
        out["balance"] = {c: b[c].to_list() for c in
                          ("report_date", "cash", "tbills", "cash_tbills", "assets", "cash_pct", "equities")}
    if buy is not None and buy.height:
        out["buybacks"] = {"date": buy["date"].to_list(), "value": buy["buybacks"].to_list()}
    return out
