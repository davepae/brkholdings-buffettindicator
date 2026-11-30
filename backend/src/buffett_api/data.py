"""Cached access to source series. Fetches when stale, falls back to cache on error.

Price routing
- Shiller pseudo-symbols (SP500TR, SP500REAL, CAPE) come from Shiller's monthly data.
- FMP is primary for everything (indices, stocks, full history).
- Alpaca fills in symbols the FMP free plan refuses (e.g. VTI, QQQ, BRK.B); its free
  plan covers 2016 onward and has no indices.
"""

import logging
import time
from dataclasses import dataclass

import polars as pl

from . import store
from .config import settings
from .sources import alpaca, fmp, fred, shiller, worldbank

log = logging.getLogger(__name__)

FRED_TTL_HOURS = 24.0


@dataclass
class PriceSeries:
    symbol: str
    source: str  # "fmp", "alpaca" or "shiller"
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


def cached_frame(name: str, fetch, ttl_hours: float, force: bool = False) -> pl.DataFrame:
    """Whole-frame cache as Parquet (for multi-column/long data). Serves stale on error."""
    path = settings.data_dir / f"{name}.parquet"
    fresh = path.exists() and (time.time() - path.stat().st_mtime) < ttl_hours * 3600
    if fresh and not force:
        return pl.read_parquet(path)
    try:
        df = fetch()
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        df.write_parquet(path)
        return df
    except Exception:
        if path.exists():
            log.warning("Refresh of %s failed; serving cached copy", name, exc_info=True)
            return pl.read_parquet(path)
        raise


def shiller_monthly(force: bool = False) -> pl.DataFrame:
    return cached_frame(
        "shiller_monthly", lambda: shiller.parse(shiller._download()), 24, force
    )


def worldbank_mcap_gdp(force: bool = False) -> pl.DataFrame:
    return cached_frame("worldbank_mcap_gdp", worldbank.market_cap_to_gdp, 24 * 7, force)


def _fetch_price(symbol: str) -> tuple[pl.DataFrame, str]:
    if symbol in shiller.SERIES:
        return shiller.derived(shiller_monthly())[symbol], "shiller"
    if symbol.startswith("PE_"):
        from . import fundamentals  # local import: fundamentals depends on this module

        return fundamentals.pe_series(symbol[3:]), "sec+fmp"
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


def refresh_index_incremental(symbol: str) -> None:
    """Top up a cached index series with recent bars (one FMP call instead of ~6).

    Only for unadjusted index levels; adjusted stock prices can shift historically and
    are refetched in full when their cache expires.
    """
    symbol = symbol.upper()
    key = f"px:{symbol}"
    cached = store.load(key)
    if cached.is_empty():
        price_series(symbol, force=True)
        return
    start = cached["date"].max().isoformat()
    recent = fmp.daily_close(symbol, start=start)
    merged = (
        pl.concat([cached.filter(pl.col("date") < recent["date"].min()), recent])
        .unique("date", keep="last")
        .sort("date")
    )
    store.save(key, "fmp", merged)
