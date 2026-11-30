"""Derived analytics: forward returns vs. valuation, and detrended price z-scores."""

import numpy as np
import polars as pl


def log_trend_zscore(df: pl.DataFrame) -> np.ndarray:
    """Z-score of log(value) around its own log-linear trend (OLS over the full series).

    Puts any growing series (a price, the indicator) on a comparable "how stretched vs.
    its own history" scale.
    """
    t = df["date"].cast(pl.Int32).to_numpy() / 365.25
    y = np.log(df["value"].to_numpy())
    if len(y) < 3:
        return np.full(len(y), np.nan)
    slope, intercept = np.polyfit(t, y, 1)
    resid = y - (intercept + slope * t)
    sd = resid.std(ddof=2)
    return resid / sd if sd > 0 else np.zeros_like(resid)


def _ols(x: np.ndarray, y: np.ndarray) -> dict:
    slope, intercept = np.polyfit(x, y, 1)
    pred = intercept + slope * x
    ss_res = float(((y - pred) ** 2).sum())
    ss_tot = float(((y - y.mean()) ** 2).sum())
    return {
        "slope": float(slope),
        "intercept": float(intercept),
        "r2": 1 - ss_res / ss_tot if ss_tot > 0 else 0.0,
        "resid_sd": float(np.sqrt(ss_res / max(len(x) - 2, 1))),
    }


def forward_returns(
    q: pl.DataFrame, prices: pl.DataFrame, horizon_years: int, current: dict
) -> dict:
    """For each quarter-end t: indicator at t vs. the asset's annualized return t -> t+h.

    `q` has date, ratio, deviation_pct; `prices` has date, value.
    `current` has ratio and deviation_pct for today's estimate (for the implied return).
    Fits annualized return against log(ratio) and against deviation-from-trend.
    """
    px = prices.sort("date").rename({"value": "p0"})
    start = q.select("date", "ratio", "deviation_pct").join_asof(
        px, on="date", strategy="backward", tolerance="7d"
    )
    end = start.select(
        "date", pl.col("date").dt.offset_by(f"{horizon_years}y").alias("end_date")
    ).join_asof(
        px.rename({"date": "end_date", "p0": "p1"}),
        on="end_date", strategy="backward", tolerance="7d",
    )
    last_px_date = px["date"].max()
    df = (
        start.join(end, on="date")
        .filter(pl.col("end_date") <= last_px_date)
        .drop_nulls(["p0", "p1"])
        .with_columns(
            (((pl.col("p1") / pl.col("p0")) ** (1 / horizon_years) - 1) * 100).alias("ann_return")
        )
    )
    out: dict = {
        "horizon_years": horizon_years,
        "points": {
            "date": df["date"].cast(pl.Utf8).to_list(),
            "ratio": df["ratio"].round(2).to_list(),
            "deviation_pct": df["deviation_pct"].round(2).to_list(),
            "ann_return": df["ann_return"].round(2).to_list(),
        },
        "fits": None,
    }
    if df.height < 8:
        return out
    y = df["ann_return"].to_numpy()
    by_ratio = _ols(np.log(df["ratio"].to_numpy()), y)
    by_dev = _ols(df["deviation_pct"].to_numpy(), y)
    by_ratio["implied_now"] = by_ratio["intercept"] + by_ratio["slope"] * np.log(current["ratio"])
    by_dev["implied_now"] = by_dev["intercept"] + by_dev["slope"] * current["deviation_pct"]
    out["fits"] = {"log_ratio": by_ratio, "deviation": by_dev}
    return out
