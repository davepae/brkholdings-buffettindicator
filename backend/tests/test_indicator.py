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



def test_forward_returns_annualizes():
    from buffett_api import analytics

    qd = [date(2000 + i, 12, 31) for i in range(12)]
    q = pl.DataFrame({"date": qd, "ratio": [100.0 + i for i in range(12)],
                      "deviation_pct": [float(i) for i in range(12)]})
    px = pl.DataFrame({"date": qd, "value": [100 * 1.1**i for i in range(12)]})
    res = analytics.forward_returns(q, px, 1, {"ratio": 110.0, "deviation_pct": 5.0})
    assert res["points"]["ann_return"] == pytest.approx([10.0] * 11)
    assert res["fits"]["deviation"]["implied_now"] == pytest.approx(10.0)


def test_shiller_total_return_reinvests_dividends():
    from buffett_api.sources import shiller

    monthly = pl.DataFrame({
        "date": [date(2000, 1, 31), date(2000, 2, 29), date(2000, 3, 31)],
        "price": [100.0, 100.0, 100.0],
        "dividend": [12.0, 12.0, 12.0],  # annualized -> 1/month
        "cpi": [100.0, 100.0, 110.0],
        "cape": [20.0, 21.0, 22.0],
    })
    out = shiller.derived(monthly)
    tr = out["SP500TR"]["value"].to_list()
    assert tr[1] / tr[0] == pytest.approx(1.01) and tr[2] / tr[1] == pytest.approx(1.01)
    real = out["SP500REAL"]["value"].to_list()
    assert real[2] / real[1] == pytest.approx(1.01 / 1.1)
    assert out["CAPE"]["value"].to_list() == [20.0, 21.0, 22.0]
