"""DuckDB-backed cache of raw time series (one row per series/date)."""

import time
from datetime import datetime, timedelta

import duckdb
import polars as pl

from .config import settings

_SCHEMA = """
CREATE TABLE IF NOT EXISTS series (
    series_id TEXT, date DATE, value DOUBLE,
    PRIMARY KEY (series_id, date)
);
CREATE TABLE IF NOT EXISTS series_meta (
    series_id TEXT PRIMARY KEY, source TEXT, fetched_at TIMESTAMP
);
"""


def connect(retries: int = 40) -> duckdb.DuckDBPyConnection:
    """Open the cache DB. DuckDB allows one writing process at a time, so if another
    process (e.g. the ingest CLI vs. the API) holds the lock, wait briefly and retry."""
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    for attempt in range(retries):
        try:
            con = duckdb.connect(str(settings.db_path))
            break
        except duckdb.IOException:
            if attempt == retries - 1:
                raise
            time.sleep(0.25)
    con.execute(_SCHEMA)
    return con


def save(series_id: str, source: str, df: pl.DataFrame) -> None:
    """Replace a series. `df` must have columns date (Date) and value (Float64)."""
    with connect() as con:
        con.execute("BEGIN")
        con.execute("DELETE FROM series WHERE series_id = ?", [series_id])
        rows = df.select(pl.lit(series_id).alias("series_id"), "date", "value")
        con.register("incoming", rows.to_arrow())
        con.execute("INSERT INTO series SELECT series_id, date, value FROM incoming")
        con.execute(
            "INSERT OR REPLACE INTO series_meta VALUES (?, ?, ?)",
            [series_id, source, datetime.now()],
        )
        con.execute("COMMIT")


def load(series_id: str) -> pl.DataFrame:
    with connect() as con:
        rows = con.execute(
            "SELECT date, value FROM series WHERE series_id = ? ORDER BY date",
            [series_id],
        ).fetchall()
    return pl.DataFrame(rows, schema={"date": pl.Date, "value": pl.Float64}, orient="row")


def source_of(series_id: str) -> str | None:
    with connect() as con:
        row = con.execute(
            "SELECT source FROM series_meta WHERE series_id = ?", [series_id]
        ).fetchone()
    return row[0] if row else None


def is_fresh(series_id: str, ttl_hours: float | None = None) -> bool:
    ttl = settings.cache_ttl_hours if ttl_hours is None else ttl_hours
    with connect() as con:
        row = con.execute(
            "SELECT fetched_at FROM series_meta WHERE series_id = ?", [series_id]
        ).fetchone()
    return bool(row) and datetime.now() - row[0] < timedelta(hours=ttl)
