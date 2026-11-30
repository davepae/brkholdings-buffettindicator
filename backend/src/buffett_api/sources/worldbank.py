"""World Bank: market capitalization of listed domestic companies (% of GDP), annual."""

import httpx
import polars as pl

INDICATOR = "CM.MKT.LCAP.GD.ZS"
BASE = "https://api.worldbank.org/v2"


def _get(path: str, **params) -> list:
    resp = httpx.get(f"{BASE}/{path}", params={"format": "json", **params}, timeout=60)
    resp.raise_for_status()
    body = resp.json()
    if not isinstance(body, list) or len(body) < 2:
        raise RuntimeError(f"Unexpected World Bank response for {path}")
    return body[1] or []


def countries() -> pl.DataFrame:
    """Real countries only (aggregates like 'World' or 'High income' excluded)."""
    rows = _get("country", per_page=400)
    return pl.DataFrame([
        {"iso3": r["id"], "iso2": r["iso2Code"], "name": r["name"], "region": r["region"]["value"]}
        for r in rows
        if r["region"]["id"] != "NA"
    ])


def market_cap_to_gdp(start_year: int = 1975) -> pl.DataFrame:
    """Long frame: iso3, name, year, value."""
    rows = _get(f"country/all/indicator/{INDICATOR}", per_page=20000, date=f"{start_year}:2100")
    df = pl.DataFrame([
        {"iso3": r["countryiso3code"], "year": int(r["date"]), "value": r["value"]}
        for r in rows
        if r["value"] is not None and r["countryiso3code"]
    ])
    meta = countries()
    return df.join(meta.select("iso3", "name", "region"), on="iso3", how="inner").sort("iso3", "year")
