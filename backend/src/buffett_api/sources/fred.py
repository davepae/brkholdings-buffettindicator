"""FRED via the public fredgraph CSV endpoint (no API key needed)."""

import io

import httpx
import polars as pl

URL = "https://fred.stlouisfed.org/graph/fredgraph.csv"

# Series used by the indicator.
Z1_EQUITIES = "NCBEILQ027S"  # Nonfinancial corp. business; corporate equities; liability, level ($M)
GDP = "GDP"  # Nominal GDP, SAAR ($B)
GNP = "GNP"  # Nominal GNP, SAAR ($B)


def fetch(series_id: str) -> pl.DataFrame:
    resp = httpx.get(URL, params={"id": series_id}, timeout=30, follow_redirects=True)
    resp.raise_for_status()
    df = pl.read_csv(io.BytesIO(resp.content), infer_schema=False)
    return (
        df.rename({df.columns[0]: "date", df.columns[1]: "value"})
        .with_columns(
            pl.col("date").str.to_date(),
            pl.col("value").cast(pl.Float64, strict=False),
        )
        .drop_nulls("value")
    )
