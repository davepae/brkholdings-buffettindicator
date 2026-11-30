"""Robert Shiller's monthly S&P data (ie_data.xls): prices, dividends, CPI, CAPE since 1871.

The file's download URL changes when it is updated, so it is discovered from shillerdata.com.
"""

import re

import httpx
import polars as pl
import xlrd

HOME = "https://shillerdata.com/"
# The page links the file as "//img1.wsimg.com/blobby/go/<site>/downloads/<uuid>/ie_data.xls".
LINK_RE = re.compile(r"blobby/go/[^\"' <>]+?/ie_data\.xls")
UA = {"User-Agent": "Mozilla/5.0 (compatible; buffett-indicator/0.1)"}

# Pseudo-symbols exposed as price-like series.
SERIES = {
    "SP500TR": "S&P 500 total return (dividends reinvested)",
    "SP500REAL": "S&P 500 real total return (CPI-adjusted)",
    "CAPE": "Shiller CAPE (P/E10)",
}


class ShillerError(RuntimeError):
    pass


def _download() -> bytes:
    page = httpx.get(HOME, headers=UA, timeout=30, follow_redirects=True)
    page.raise_for_status()
    m = LINK_RE.search(page.text)
    if not m:
        raise ShillerError("Couldn't find the ie_data.xls link on shillerdata.com")
    url = f"https://img1.wsimg.com/{m.group(0)}"
    resp = httpx.get(url, headers=UA, timeout=60, follow_redirects=True)
    resp.raise_for_status()
    return resp.content


def _num(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and v != "" else None


def parse(content: bytes) -> pl.DataFrame:
    """Monthly frame: date (month end), price, dividend (annualized), cpi, cape."""
    sheet = xlrd.open_workbook(file_contents=content).sheet_by_name("Data")
    rows = []
    for r in range(sheet.nrows):
        d = _num(sheet.cell_value(r, 0))
        p = _num(sheet.cell_value(r, 1))
        if d is None or p is None or d < 1800:
            continue
        year = int(d)
        month = round((d - year) * 100)  # 2026.1 means October
        rows.append({
            "year": year, "month": month, "price": p,
            "dividend": _num(sheet.cell_value(r, 2)),
            "cpi": _num(sheet.cell_value(r, 4)),
            "cape": _num(sheet.cell_value(r, 12)),
        })
    if not rows:
        raise ShillerError("ie_data.xls had no data rows")
    schema = {"year": pl.Int32, "month": pl.Int8, "price": pl.Float64,
              "dividend": pl.Float64, "cpi": pl.Float64, "cape": pl.Float64}
    return (
        pl.DataFrame(rows, schema=schema)
        .with_columns(pl.date(pl.col("year"), pl.col("month"), 1).dt.month_end().alias("date"))
        .select("date", "price", "dividend", "cpi", "cape")
        .sort("date")
        .with_columns(pl.col("dividend").forward_fill(), pl.col("cpi").forward_fill())
    )


def derived(monthly: pl.DataFrame) -> dict[str, pl.DataFrame]:
    """Total-return, real total-return and CAPE series as (date, value) frames."""
    p = monthly["price"].to_list()
    dv = monthly["dividend"].to_list()
    tr = [1.0]
    for i in range(1, len(p)):
        div = (dv[i] or 0.0) / 12  # Shiller dividends are annualized
        tr.append(tr[-1] * (p[i] + div) / p[i - 1])
    df = monthly.with_columns(pl.Series("tr", tr))
    cpi_last = df["cpi"].drop_nulls()[-1]
    df = df.with_columns((pl.col("tr") * cpi_last / pl.col("cpi")).alias("real"))
    base = df["tr"][-1] / p[-1]  # scale TR so its latest value matches the price level
    out = {
        "SP500TR": df.select("date", (pl.col("tr") / base).alias("value")),
        "SP500REAL": df.select("date", (pl.col("real") / base).alias("value")),
        "CAPE": df.select("date", pl.col("cape").alias("value")),
    }
    return {k: v.drop_nulls() for k, v in out.items()}


def fetch_all() -> dict[str, pl.DataFrame]:
    return derived(parse(_download()))
