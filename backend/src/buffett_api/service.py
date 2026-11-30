"""Builds the indicator payloads (with a short in-memory cache)."""

import time
from dataclasses import dataclass
from typing import Literal

import polars as pl

from . import data, indicator
from .config import settings
from .sources import fred

Method = Literal["z1_gdp", "z1_gnp"]
OUTPUT_SERIES = {"z1_gdp": fred.GDP, "z1_gnp": fred.GNP}
_TTL_S = 15 * 60


@dataclass
class Built:
    quarterly: pl.DataFrame
    daily: pl.DataFrame  # empty if the proxy is unavailable
    trend: indicator.Trend
    built_at: float


_cache: dict[str, Built] = {}


def build(method: Method) -> Built:
    hit = _cache.get(method)
    if hit and time.time() - hit.built_at < _TTL_S:
        return hit
    z1 = data.fred_series(fred.Z1_EQUITIES)
    out = data.fred_series(OUTPUT_SERIES[method])
    q = indicator.quarterly_ratio(z1, out)
    trend = indicator.fit_trend(q)
    q = indicator.add_trend_columns(q, trend)
    try:
        proxy = data.price_series(settings.daily_proxy).df
        d = indicator.add_trend_columns(indicator.daily_estimate(q, proxy), trend)
    except Exception:  # noqa: BLE001 - daily estimate is optional
        d = pl.DataFrame()
    built = Built(q, d, trend, time.time())
    _cache[method] = built
    return built


def current(b: Built) -> dict:
    """Latest daily estimate if available, else latest official quarter."""
    row = (b.daily if b.daily.height else b.quarterly).row(-1, named=True)
    return row


def clear_cache() -> None:
    _cache.clear()
