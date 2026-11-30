"""Refresh source data and print a sanity report.

    uv run python -m buffett_api.ingest
"""

import polars as pl

from . import data, indicator
from .config import settings
from .sources import fred
from .sources.fmp import FMPError


def main() -> None:
    z1 = data.fred_series(fred.Z1_EQUITIES, force=True)
    gdp = data.fred_series(fred.GDP, force=True)
    gnp = data.fred_series(fred.GNP, force=True)
    print(f"Z.1 equities: {z1.height} obs, {z1['date'].min()} → {z1['date'].max()}")
    print(f"GDP:          {gdp.height} obs, {gdp['date'].min()} → {gdp['date'].max()}")
    print(f"GNP:          {gnp.height} obs, {gnp['date'].min()} → {gnp['date'].max()}")

    q = indicator.quarterly_ratio(z1, gdp)
    trend = indicator.fit_trend(q)
    q = indicator.add_trend_columns(q, trend)
    print(f"\nTrend: {trend.slope * 100:.2f}%/yr drift, σ(log)={trend.sigma:.3f}")
    print("\nReference quarters (Z.1 / GDP):")
    refs = ["1953-03-31", "1968-12-31", "1982-06-30", "2000-03-31", "2009-03-31",
            "2021-03-31"]
    print(
        q.filter(pl.col("date").cast(pl.Utf8).is_in(refs))
        .select("date", pl.col("ratio").round(1), pl.col("deviation_pct").round(0))
    )
    last = q.row(-1, named=True)
    pct = indicator.percentile_of(last["ratio"], q["ratio"])
    print(f"\nLatest official: {last['date']}  {last['ratio']:.1f}%  "
          f"(percentile {pct:.0f}, {last['deviation_pct']:+.0f}% vs trend)")

    try:
        proxy = data.price_series(settings.daily_proxy, force=True).df
    except FMPError as e:
        print(f"\nDaily estimate skipped: {e}")
        return
    d = indicator.daily_estimate(q, proxy)
    tail = d.row(-1, named=True)
    print(f"Daily estimate via {settings.daily_proxy}: {tail['date']}  {tail['ratio']:.1f}%  "
          f"({d.height} days since {d['date'].min()})")


if __name__ == "__main__":
    main()
