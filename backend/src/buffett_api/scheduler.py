"""Background refresh loop: keeps source data current while the API runs."""

import asyncio
import logging
from datetime import datetime

from . import berkshire, data, service
from .config import settings
from .sources import fred

log = logging.getLogger(__name__)

INTERVAL_S = 6 * 3600
status: dict = {"last_run": None, "last_ok": None, "errors": [], "next_run": None}


def refresh_once() -> list[str]:
    errors: list[str] = []
    steps = [
        *[(f"FRED {s}", lambda s=s: data.fred_series(s, force=True))
          for s in (fred.Z1_EQUITIES, fred.GDP, fred.GNP)],
        (settings.daily_proxy, lambda: data.refresh_index_incremental(settings.daily_proxy)),
        ("Shiller", data.shiller_monthly),  # 24h cache TTL
        ("World Bank", data.worldbank_mcap_gdp),  # 7d cache TTL
    ]
    for name, fn in steps:
        try:
            fn()
        except Exception as e:  # noqa: BLE001 - one failed source shouldn't stop the rest
            log.warning("Refresh of %s failed: %s", name, type(e).__name__)
            errors.append(f"{name}: {type(e).__name__}")
    service.clear_cache()
    berkshire.refresh()  # incremental; first run backfills ~10 years of filings
    if berkshire.status.get("state") == "error":
        errors.append(f"Berkshire: {berkshire.status.get('error')}")
    return errors


async def run_forever() -> None:
    while True:
        status["last_run"] = datetime.now().isoformat(timespec="seconds")
        errors = await asyncio.to_thread(refresh_once)
        status["errors"] = errors
        if not errors:
            status["last_ok"] = status["last_run"]
        next_ts = datetime.now().timestamp() + INTERVAL_S
        status["next_run"] = datetime.fromtimestamp(next_ts).isoformat(timespec="seconds")
        await asyncio.sleep(INTERVAL_S)
