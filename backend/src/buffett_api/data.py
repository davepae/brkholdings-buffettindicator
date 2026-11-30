"""Cached access to source series. Fetches when stale, falls back to cache on error."""

import logging

import polars as pl

from . import store
from .sources import fmp, fred

log = logging.getLogger(__name__)

FRED_TTL_HOURS = 24.0


def _cached(series_id: str, source: str, fetch, ttl: float | None = None) -> pl.DataFrame:
    if store.is_fresh(series_id, ttl):
        return store.load(series_id)
    try:
        df = fetch()
        store.save(series_id, source, df)
        return df
    except Exception:
        cached = store.load(series_id)
        if cached.height:
            log.warning("Refresh of %s failed; serving cached copy", series_id, exc_info=True)
            return cached
        raise


def fred_series(series_id: str, force: bool = False) -> pl.DataFrame:
    ttl = 0 if force else FRED_TTL_HOURS
    return _cached(f"fred:{series_id}", "fred", lambda: fred.fetch(series_id), ttl)


def price_series(symbol: str, force: bool = False) -> pl.DataFrame:
    symbol = symbol.upper()
    ttl = 0 if force else None
    return _cached(f"fmp:{symbol}", "fmp", lambda: fmp.daily_close(symbol), ttl)
