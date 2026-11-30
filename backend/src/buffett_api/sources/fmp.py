"""Financial Modeling Prep (stable API) daily prices."""

from datetime import date, timedelta

import httpx
import polars as pl

from ..config import settings

BASE = "https://financialmodelingprep.com/stable"


class FMPError(RuntimeError):
    pass


def _get(path: str, **params) -> list | dict:
    if not settings.fmp_api_key:
        raise FMPError("FMP_API_KEY is not set (add it to .env)")
    resp = httpx.get(
        f"{BASE}/{path}",
        params={**params, "apikey": settings.fmp_api_key},
        timeout=60,
    )
    if resp.status_code != 200:
        # Never echo the request URL: it contains the API key.
        raise FMPError(f"FMP {path} returned HTTP {resp.status_code}: {resp.text[:200]}")
    data = resp.json()
    if isinstance(data, dict) and "Error Message" in data:
        raise FMPError(data["Error Message"])
    return data


PAGE_LIMIT = 5000  # FMP returns at most this many rows per request
MAX_PAGES = 10


def _paged(path: str, symbol: str, start: str) -> list[dict]:
    """Walk backwards in time: FMP returns the newest PAGE_LIMIT rows of the range."""
    rows: list[dict] = []
    to: str | None = None
    for _ in range(MAX_PAGES):
        params = {"symbol": symbol, "from": start}
        if to:
            params["to"] = to
        page = _get(path, **params)
        if not page:
            break
        rows.extend(page)
        if len(page) < PAGE_LIMIT:
            break
        oldest = min(r["date"] for r in page)
        to = (date.fromisoformat(oldest) - timedelta(days=1)).isoformat()
    return rows


def daily_close(symbol: str, start: str = "1900-01-01") -> pl.DataFrame:
    """Daily adjusted close (falls back to close) for a stock, ETF or index."""
    try:
        # Total-return-style prices; the free plan allows this for stocks but not indices.
        rows = _paged("historical-price-eod/dividend-adjusted", symbol, start)
    except FMPError:
        rows = []
    if not rows:
        rows = _paged("historical-price-eod/full", symbol, start)
    if not rows:
        raise FMPError(f"No price data for {symbol!r}")
    df = pl.DataFrame(rows, infer_schema_length=None)
    price_col = next(c for c in ("adjClose", "close", "price") if c in df.columns)
    return (
        df.select(
            pl.col("date").str.to_date(),
            pl.col(price_col).cast(pl.Float64).alias("value"),
        )
        .drop_nulls()
        .unique("date")
        .sort("date")
    )


def daily_close_split_adjusted(symbol: str, start: str = "1900-01-01") -> pl.DataFrame:
    """Split-adjusted (not dividend-adjusted) closes, for valuation ratios like P/E."""
    rows = _paged("historical-price-eod/full", symbol, start)
    if not rows:
        raise FMPError(f"No price data for {symbol!r}")
    return (
        pl.DataFrame(rows, infer_schema_length=None)
        .select(pl.col("date").str.to_date(), pl.col("close").cast(pl.Float64).alias("value"))
        .drop_nulls()
        .unique("date")
        .sort("date")
    )


def search(query: str, limit: int = 10) -> list[dict]:
    return _get("search-symbol", query=query, limit=limit)
