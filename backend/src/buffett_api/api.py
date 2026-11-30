"""HTTP API. Run: uv run uvicorn buffett_api.api:app --reload --port 8000"""

import asyncio
import contextlib
import logging
import os
import re
from contextlib import asynccontextmanager
from functools import lru_cache

import polars as pl
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.gzip import GZipMiddleware

from . import analytics, berkshire, data, indicator, scheduler, service
from .config import settings
from .service import Method
from .sources import fmp, shiller

log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    task = None
    if os.environ.get("BUFFETT_NO_SCHEDULER") != "1":
        task = asyncio.create_task(scheduler.run_forever())
    yield
    if task:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Buffett Indicator API", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1000)

METHOD_LABELS = {
    "z1_gdp": "Corporate equities (Fed Z.1) / GDP",
    "z1_gnp": "Corporate equities (Fed Z.1) / GNP",
}
SYMBOL_RE = re.compile(r"^\^?[A-Za-z0-9.\-=_]{1,18}$")


def _redact(msg: str) -> str:
    for secret in (settings.fmp_api_key, settings.alpaca_key_id, settings.alpaca_secret_key):
        if secret:
            msg = msg.replace(secret, "***")
    return msg


def _columns(df: pl.DataFrame, cols: list[str]) -> dict:
    out = {"date": df["date"].cast(pl.Utf8).to_list()}
    for c in cols:
        s = df[c]
        out[c] = s.round(2).to_list() if s.dtype.is_float() else s.to_list()
    return out


TREND_COLS = ["trend", "band_m2", "band_m1", "band_p1", "band_p2", "deviation_pct", "zscore"]


@app.get("/api/health")
def health() -> dict:
    return {
        "ok": True,
        "fmp_key": bool(settings.fmp_api_key),
        "alpaca_keys": bool(settings.alpaca_key_id and settings.alpaca_secret_key),
        "daily_proxy": settings.daily_proxy,
        "refresh": scheduler.status,
    }


@app.get("/api/indicator")
def get_indicator(method: Method = "z1_gdp") -> dict:
    b = service.build(method)
    q, d = b.quarterly, b.daily
    official = q.row(-1, named=True)
    cur = service.current(b)
    return {
        "method": method,
        "label": METHOD_LABELS[method],
        "summary": {
            "official": {"date": str(official["date"]), "ratio": official["ratio"]},
            "estimate": (
                {
                    "date": str(cur["date"]),
                    "ratio": cur["ratio"],
                    "anchor_date": str(cur["anchor_date"]),
                    "output_extrapolated": cur["output_extrapolated"],
                    "proxy": settings.daily_proxy,
                }
                if d.height
                else None
            ),
            "percentile": indicator.percentile_of(cur["ratio"], q["ratio"]),
            "deviation_pct": cur["deviation_pct"],
            "zscore": cur["zscore"],
            "trend": {"drift_pct_per_year": (2.718281828 ** b.trend.slope - 1) * 100,
                      "sigma_log": b.trend.sigma},
            "history_start": str(q["date"].min()),
            "all_time_high": {"date": str(q.sort("ratio")["date"][-1]), "ratio": q["ratio"].max()},
        },
        "quarterly": _columns(q, ["ratio", "mcap_b", "output_b", *TREND_COLS]),
        "daily": _columns(d, ["ratio", *TREND_COLS]) if d.height else None,
    }


def _price_or_404(symbol: str) -> data.PriceSeries:
    if not SYMBOL_RE.match(symbol):
        raise HTTPException(400, "Invalid symbol")
    try:
        return data.price_series(symbol)
    except Exception as e:  # noqa: BLE001 - provider errors vary; surfaced redacted
        log.info("price lookup failed for %s: %s", symbol, _redact(str(e)))
        msg = _redact(str(e))
        if symbol.upper().startswith("PE_"):
            msg = f"P/E unavailable for {symbol[3:].upper()}: {msg}"
        elif "subscription" in msg or "402" in msg:
            msg = f"{symbol.upper()} isn't available on the free FMP or Alpaca plans."
        elif "No " in msg:
            msg = f"No price data found for {symbol.upper()}."
        raise HTTPException(404, msg) from None


@app.get("/api/prices")
def get_prices(symbol: str = Query(..., max_length=18)) -> dict:
    p = _price_or_404(symbol)
    df = p.df.filter(pl.col("value") > 0)
    z = analytics.log_trend_zscore(df)
    return {
        "symbol": p.symbol,
        "name": shiller.SERIES.get(p.symbol) or (f"{p.symbol[3:]} P/E (trailing 12m)" if p.symbol.startswith("PE_") else None),
        "source": p.source,
        "start": str(df["date"].min()),
        "end": str(df["date"].max()),
        "date": df["date"].cast(pl.Utf8).to_list(),
        "value": df["value"].round(4).to_list(),
        "zscore": [round(float(v), 3) for v in z],
    }


@lru_cache(maxsize=256)
def _search(q: str) -> tuple:
    rows = fmp.search(q, limit=20)
    us = {"NASDAQ", "NYSE", "AMEX", "CBOE", "INDEX", "NYSEARCA", "BATS"}
    rows.sort(key=lambda r: (r.get("exchange") not in us, r.get("symbol", "") != q.upper()))
    return tuple(
        {"symbol": r["symbol"], "name": r.get("name", ""), "exchange": r.get("exchange", "")}
        for r in rows[:10]
    )


@app.get("/api/search")
def search(q: str = Query(..., min_length=1, max_length=40)) -> list[dict]:
    try:
        return list(_search(q.strip()))
    except Exception as e:  # noqa: BLE001 - provider errors vary; surfaced redacted
        raise HTTPException(502, _redact(str(e))) from None


@app.get("/api/forward-returns")
def forward_returns(
    method: Method = "z1_gdp",
    symbol: str = Query("SP500TR", max_length=16),
    horizon: int = Query(10, ge=1, le=20),
) -> dict:
    b = service.build(method)
    p = _price_or_404(symbol)
    res = analytics.forward_returns(b.quarterly, p.df, horizon, service.current(b))
    return {"symbol": p.symbol, "source": p.source, **res}


@app.get("/api/global")
def global_mcap_gdp() -> dict:
    """World Bank market cap of listed domestic companies (% of GDP), by country and year."""
    try:
        df = data.worldbank_mcap_gdp()
    except Exception as e:  # noqa: BLE001 - surfaced to the client
        raise HTTPException(502, f"World Bank data unavailable: {type(e).__name__}") from None
    latest = (
        df.sort("year")
        .group_by("iso3", "name", "region")
        .agg(pl.col("year").last(), pl.col("value").last())
        .sort("value", descending=True)
    )
    series = {
        iso: {"year": g["year"].to_list(), "value": g["value"].round(1).to_list()}
        for (iso,), g in df.sort("year").group_by("iso3")
    }
    return {
        "indicator": "CM.MKT.LCAP.GD.ZS",
        "latest": latest.with_columns(pl.col("value").round(1)).to_dicts(),
        "series": series,
    }


@app.get("/api/berkshire/summary")
def berkshire_summary() -> dict:
    return {"status": berkshire.status, **berkshire.balance()}


@app.get("/api/berkshire/holdings")
def berkshire_holdings(period: str | None = Query(None, max_length=10)) -> dict:
    return {"status": berkshire.status, **berkshire.holdings(period)}


@app.get("/api/berkshire/trades")
def berkshire_trades(scope: str = Query("berkshire", pattern="^(berkshire|insiders)$")) -> dict:
    return {"status": berkshire.status, "rows": berkshire.trades(scope)}
