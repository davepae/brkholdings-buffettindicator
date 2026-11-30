from datetime import date

import polars as pl
import pytest

from buffett_api import indicator


def _q(dates, values):
    return pl.DataFrame({"date": dates, "value": values})


def test_quarterly_ratio_units_and_quarter_end():
    z1 = _q([date(2020, 1, 1)], [40_000_000.0])  # $40T in $M
    gdp = _q([date(2020, 1, 1)], [20_000.0])  # $20T in $B
    q = indicator.quarterly_ratio(z1, gdp)
    assert q["date"][0] == date(2020, 3, 31)
    assert q["ratio"][0] == pytest.approx(200.0)


def test_trend_recovers_exponential_drift():
    dates = [date(1950 + i, 3, 31) for i in range(60)]
    q = pl.DataFrame({"date": dates, "ratio": [50 * 1.02**i for i in range(60)]})
    t = indicator.fit_trend(q)
    assert t.slope == pytest.approx(0.0198, abs=1e-3)  # ln(1.02)
    out = indicator.add_trend_columns(q, t)
    assert out["deviation_pct"].abs().max() < 0.5


def test_daily_estimate_scales_with_proxy_and_extrapolates():
    q = pl.DataFrame({
        "date": [date(2024, 3, 31), date(2024, 6, 30), date(2024, 9, 30),
                 date(2024, 12, 31), date(2025, 3, 31)],
        "mcap_b": [100.0, 100, 100, 100, 100],
        "output_b": [100.0, 101, 102, 103, 104],
    })
    proxy = pl.DataFrame({
        "date": [date(2025, 3, 31), date(2025, 4, 30)],
        "value": [10.0, 11.0],
    })
    d = indicator.daily_estimate(q, proxy)
    last = d.row(-1, named=True)
    assert last["mcap_b"] == pytest.approx(110.0)
    assert last["output_extrapolated"] is True
    assert last["output_b"] > 104


def test_percentile():
    assert indicator.percentile_of(3, pl.Series([1, 2, 3, 4])) == 50.0


def test_splice_rescales_older_segment():
    from buffett_api.data import splice

    newer = pl.DataFrame({"date": [date(2016, 1, 4), date(2016, 1, 5)], "value": [50.0, 51.0]})
    older = pl.DataFrame({
        "date": [date(2015, 12, 31), date(2016, 1, 4), date(2016, 1, 5)],
        "value": [99.0, 100.0, 102.0],
    })
    out = splice(newer, older)
    assert out["date"].to_list() == [date(2015, 12, 31), date(2016, 1, 4), date(2016, 1, 5)]
    assert out["value"].to_list() == pytest.approx([49.5, 50.0, 51.0])
