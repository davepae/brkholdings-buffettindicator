"""Cached access to source series. Fetches when stale, falls back to cache on error.

Price routing
- FMP is primary for everything (indices, stocks, full history).
- Alpaca fills in symbols the FMP free plan refuses (e.g. VTI, QQQ, BRK.B); its free
  plan covers 2016 onward and has no indices.
"""

import logging
from dataclasses import dataclass

import polars as pl

from . import store
from .sources import alpaca, fmp, fred

log = logging.getLogger(__name__)

FRED_TTL_HOURS = 24.0


@dataclass
class PriceSeries:
    symbol: str
    source: str  # "fmp" or "alpaca"
    df: pl.DataFrame


def _cached(series_id: str, fetch, ttl: float | None = None) -> tuple[pl.DataFrame, str]:
    """`fetch` returns (df, source). Returns (df, source)."""
    if store.is_fresh(series_id, ttl):
        return store.load(series_id), store.source_of(series_id) or ""
    try:
        df, source = fetch()
        store.save(series_id, source, df)
        return df, source
    except Exception:
        cached = store.load(series_id)
        if cached.height:
            log.warning("Refresh of %s failed; serving cached copy", series_id, exc_info=True)
            return cached, store.source_of(series_id) or ""
        raise


def fred_series(series_id: str, force: bool = False) -> pl.DataFrame:
    ttl = 0 if force else FRED_TTL_HOURS
    df, _ = _cached(f"fred:{series_id}", lambda: (fred.fetch(series_id), "fred"), ttl)
    return df


def _fetch_price(symbol: str) -> tuple[pl.DataFrame, str]:
    fmp_symbol = symbol.replace(".", "-")  # BRK.B -> BRK-B (FMP style)
    try:
        return fmp.daily_close(fmp_symbol), "fmp"
    except fmp.FMPError as fmp_err:
        if symbol.startswith("^"):
            raise  # Alpaca has no index data
        alpaca_symbol = symbol.replace("-", ".")  # BRK-B -> BRK.B (Alpaca style)
        try:
            df = alpaca.daily_close(alpaca_symbol)
        except alpaca.AlpacaError as alp_err:
            raise fmp.FMPError(f"FMP: {fmp_err} | Alpaca: {alp_err}") from alp_err
        log.info("FMP unavailable for %s (%s); using Alpaca", symbol, fmp_err)
        return df, "alpaca"


def price_series(symbol: str, force: bool = False) -> PriceSeries:
    symbol = symbol.strip().upper().replace(".", "-")  # one cache key for BRK.B / BRK-B
    df, source = _cached(f"px:{symbol}", lambda: _fetch_price(symbol), 0 if force else None)
    return PriceSeries(symbol, source, df)
