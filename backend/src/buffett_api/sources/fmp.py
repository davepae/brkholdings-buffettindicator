"""Financial Modeling Prep (stable API) daily prices."""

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


def daily_close(symbol: str, start: str = "1900-01-01") -> pl.DataFrame:
    """Daily adjusted close (falls back to close) for a stock, ETF or index."""
    rows = _get("historical-price-eod/dividend-adjusted", symbol=symbol, **{"from": start})
    if not rows:
        rows = _get("historical-price-eod/full", symbol=symbol, **{"from": start})
    if not rows:
        raise FMPError(f"No price data for {symbol!r}")
    df = pl.DataFrame(rows)
    price_col = next(c for c in ("adjClose", "close", "price") if c in df.columns)
    return (
        df.select(
            pl.col("date").str.to_date(),
            pl.col(price_col).cast(pl.Float64).alias("value"),
        )
        .drop_nulls()
        .sort("date")
    )


def search(query: str, limit: int = 10) -> list[dict]:
    return _get("search-symbol", query=query, limit=limit)
