"""Alpaca market data: daily bars for US stocks and ETFs (free plan: 2016+, no indices)."""

import httpx
import polars as pl

from ..config import settings

URL = "https://data.alpaca.markets/v2/stocks/bars"


class AlpacaError(RuntimeError):
    pass


def daily_close(symbol: str, start: str = "2000-01-01") -> pl.DataFrame:
    """Split- and dividend-adjusted daily closes (consolidated SIP feed)."""
    if not (settings.alpaca_key_id and settings.alpaca_secret_key):
        raise AlpacaError("Alpaca keys are not set (ALPACA_KEY_ID / ALPACA_SECRET_KEY)")
    headers = {
        "APCA-API-KEY-ID": settings.alpaca_key_id,
        "APCA-API-SECRET-KEY": settings.alpaca_secret_key,
    }
    params = {
        "symbols": symbol, "timeframe": "1Day", "start": start, "adjustment": "all",
        "feed": "sip", "limit": 10000, "sort": "asc",
    }
    bars: list[dict] = []
    while True:
        resp = httpx.get(URL, headers=headers, params=params, timeout=60)
        if resp.status_code != 200:
            raise AlpacaError(f"Alpaca returned HTTP {resp.status_code}: {resp.text[:200]}")
        body = resp.json()
        bars.extend((body.get("bars") or {}).get(symbol, []))
        token = body.get("next_page_token")
        if not token:
            break
        params["page_token"] = token
    if not bars:
        raise AlpacaError(f"No Alpaca data for {symbol!r}")
    return pl.DataFrame(
        {"date": [b["t"][:10] for b in bars], "value": [float(b["c"]) for b in bars]}
    ).with_columns(pl.col("date").str.to_date()).unique("date").sort("date")
