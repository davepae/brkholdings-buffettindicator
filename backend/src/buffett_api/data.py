"""Cached access to source series. Fetches when stale, falls back to cache on error.

Price routing
- Indices (``^GSPC`` etc.) come from FMP; Alpaca has no index data.
- Stocks and ETFs come from Alpaca (adjusted prices, ETFs allowed on the free plan, but
  only from 2016). Older history is backfilled from FMP where the FMP plan allows it,
  rescaled to meet the Alpaca series at the join date.
- If Alpaca has nothing, FMP is used on its own.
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
    source: str  # "fmp", "alpaca", or "alpaca+fmp"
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


def splice(newer: pl.DataFrame, older: pl.DataFrame) -> pl.DataFrame:
    """Prepend `older` rows before `newer` starts, scaled so the two meet at the join.

    The scale factor comes from the last `older` close on or before `newer`'s first date,
    which absorbs differences in split/dividend adjustment between providers.
    """
    first = newer["date"].min()
    overlap = older.filter(pl.col("date") <= first)
    if overlap.is_empty():
        return newer
    factor = newer["value"][0] / overlap["value"][-1]
    head = older.filter(pl.col("date") < first).with_columns(pl.col("value") * factor)
    return pl.concat([head, newer]).sort("date")


def _fetch_price(symbol: str) -> tuple[pl.DataFrame, str]:
    if symbol.startswith("^"):
        return fmp.daily_close(symbol), "fmp"
    fmp_symbol = symbol.replace(".", "-")  # BRK.B (Alpaca) -> BRK-B (FMP)
    try:
        recent = alpaca.daily_close(symbol)
    except alpaca.AlpacaError as e:
        log.info("Alpaca unavailable for %s (%s); using FMP", symbol, e)
        return fmp.daily_close(fmp_symbol), "fmp"
    try:
        older = fmp.daily_close(fmp_symbol, start="1900-01-01")
    except fmp.FMPError as e:
        log.info("No FMP backfill for %s (%s)", symbol, e)
        return recent, "alpaca"
    if older["date"].min() >= recent["date"].min():
        return recent, "alpaca"
    return splice(recent, older), "alpaca+fmp"


def price_series(symbol: str, force: bool = False) -> PriceSeries:
    symbol = symbol.strip().upper()
    df, source = _cached(f"px:{symbol}", lambda: _fetch_price(symbol), 0 if force else None)
    return PriceSeries(symbol, source, df)
