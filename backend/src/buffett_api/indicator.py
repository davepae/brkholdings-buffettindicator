"""Buffett indicator computations.

Conventions
- FRED dates quarterly observations at the quarter's first day. We re-date them to
  the quarter's last day: Z.1 equities is an end-of-quarter level, and GDP is the
  flow for that quarter.
- Ratio = market value of equities / annualized output * 100.
"""

from dataclasses import dataclass
from typing import Literal

import numpy as np
import polars as pl

Method = Literal["z1_gdp", "z1_gnp"]


def to_quarter_end(df: pl.DataFrame) -> pl.DataFrame:
    return df.with_columns(pl.col("date").dt.offset_by("3mo").dt.offset_by("-1d"))


def quarterly_ratio(z1: pl.DataFrame, output: pl.DataFrame) -> pl.DataFrame:
    """z1 in $M, output (GDP/GNP) in $B SAAR -> columns date, mcap_b, output_b, ratio."""
    z = to_quarter_end(z1).rename({"value": "mcap_b"}).with_columns(pl.col("mcap_b") / 1000)
    o = to_quarter_end(output).rename({"value": "output_b"})
    return (
        z.join(o, on="date", how="inner")
        .with_columns((pl.col("mcap_b") / pl.col("output_b") * 100).alias("ratio"))
        .sort("date")
    )


def _years(dates: pl.Series) -> np.ndarray:
    return dates.cast(pl.Int32).to_numpy() / 365.25  # days since epoch -> years


@dataclass
class Trend:
    intercept: float
    slope: float  # log-ratio change per year
    sigma: float  # std-dev of log residuals

    def at(self, dates: pl.Series) -> np.ndarray:
        return np.exp(self.intercept + self.slope * _years(dates))


def fit_trend(q: pl.DataFrame) -> Trend:
    """Log-linear trend of the quarterly ratio (OLS on log values)."""
    t = _years(q["date"])
    y = np.log(q["ratio"].to_numpy())
    slope, intercept = np.polyfit(t, y, 1)
    sigma = float(np.std(y - (intercept + slope * t), ddof=2))
    return Trend(float(intercept), float(slope), sigma)


def add_trend_columns(df: pl.DataFrame, trend: Trend) -> pl.DataFrame:
    """Adds trend, ±1σ/±2σ bands, deviation from trend (%) and z-score."""
    base = trend.at(df["date"])
    s = trend.sigma
    return df.with_columns(
        pl.Series("trend", base),
        pl.Series("band_m2", base * np.exp(-2 * s)),
        pl.Series("band_m1", base * np.exp(-1 * s)),
        pl.Series("band_p1", base * np.exp(1 * s)),
        pl.Series("band_p2", base * np.exp(2 * s)),
    ).with_columns(
        ((pl.col("ratio") / pl.col("trend") - 1) * 100).alias("deviation_pct"),
        ((pl.col("ratio") / pl.col("trend")).log() / s).alias("zscore"),
    )


def daily_estimate(q: pl.DataFrame, proxy: pl.DataFrame) -> pl.DataFrame:
    """Daily ratio estimate.

    Market cap: last official quarter-end value scaled by the proxy's move since then.
    Output: linear interpolation between quarter ends, extrapolated past the last
    release at the trailing four-quarter growth rate.
    """
    proxy = proxy.sort("date").rename({"value": "px"})
    anchors = (
        q.select("date", "mcap_b")
        .join_asof(proxy, on="date", strategy="backward")
        .drop_nulls("px")
        .rename({"date": "anchor_date", "mcap_b": "anchor_mcap", "px": "anchor_px"})
    )
    days = proxy.filter(pl.col("date") >= anchors["anchor_date"].min())
    df = days.join_asof(anchors, left_on="date", right_on="anchor_date", strategy="backward")
    df = df.with_columns(
        (pl.col("anchor_mcap") * pl.col("px") / pl.col("anchor_px")).alias("mcap_b")
    )

    # Output interpolation in "days since epoch" space.
    qd = q["date"].cast(pl.Int32).to_numpy().astype(float)
    qo = q["output_b"].to_numpy()
    dd = df["date"].cast(pl.Int32).to_numpy().astype(float)
    out = np.interp(dd, qd, qo)
    beyond = dd > qd[-1]
    if beyond.any() and len(qo) >= 5:
        annual_growth = (qo[-1] / qo[-5]) ** (365.25 / (qd[-1] - qd[-5])) - 1
        out[beyond] = qo[-1] * (1 + annual_growth) ** ((dd[beyond] - qd[-1]) / 365.25)

    return df.with_columns(pl.Series("output_b", out)).with_columns(
        (pl.col("mcap_b") / pl.col("output_b") * 100).alias("ratio"),
        pl.Series("output_extrapolated", beyond),
    ).select("date", "mcap_b", "output_b", "ratio", "anchor_date", "output_extrapolated")


def percentile_of(value: float, history: pl.Series) -> float:
    return float((history < value).mean() * 100)
