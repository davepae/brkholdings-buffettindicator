# Buffett Indicator

A local web app for the [Buffett indicator](https://en.wikipedia.org/wiki/Buffett_indicator)
(US corporate equities ÷ GDP) with stock/index overlays and valuation analytics.

## Run

```sh
./dev.sh          # API on :8000, web app on http://localhost:3000
```

Requires `uv`, `fnm` (Node LTS) and `pnpm`. API keys are read from the environment
(e.g. `~/.zshenv`): `FMP_KEY`, `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY`, and `SEC_USER_AGENT`
(a contact email; SEC EDGAR requires one in the User-Agent). FRED, Shiller and World Bank need no key.

## Layout

- `backend/` — Python 3.13, FastAPI, Polars, DuckDB cache (`data/buffett.duckdb`).
  - `uv run python -m buffett_api.ingest` refreshes sources and prints a sanity report.
  - `uv run pytest` runs the tests.
- `frontend/` — Next.js 16, TanStack Query, Lightweight Charts v5 (main chart), ECharts (analytics).

## Data

| Series | Source |
|---|---|
| Corporate equities, market value (`NCBEILQ027S`), GDP, GNP | FRED (public CSV) |
| Indices and stocks | Financial Modeling Prep (primary) |
| Symbols FMP's free plan refuses (VTI, QQQ, BRK.B…) | Alpaca (2016+) |
| S&P 500 total return, real return, CAPE | Robert Shiller's monthly data (shillerdata.com) |
| Market cap / GDP by country | World Bank `CM.MKT.LCAP.GD.ZS` |
| Stock P/E (`PE_<ticker>` overlay) | SEC XBRL EPS + FMP split-adjusted prices |
| Berkshire 13F, Form 4, cash & T-bills, buybacks | SEC EDGAR (+ OpenFIGI for CUSIP → ticker) |

The daily estimate carries the latest official quarter forward with the S&P 500 and
extrapolates GDP at its trailing four-quarter growth rate.

The API refreshes data every 6 hours while running. The first Berkshire load backfills
~10 years of SEC filings (~300 MB, a few minutes) in the background; later runs are incremental.
