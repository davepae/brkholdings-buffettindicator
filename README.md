# Buffett Indicator

A local web app for the [Buffett indicator](https://en.wikipedia.org/wiki/Buffett_indicator)
(US corporate equities ÷ GDP) with stock/index overlays and valuation analytics.

## Run

```sh
./dev.sh          # API on :8000, web app on http://localhost:3000
```

Requires `uv`, `fnm` (Node LTS) and `pnpm`. API keys are read from the environment
(e.g. `~/.zshenv`): `FMP_KEY`, `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY`. FRED needs no key.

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

The daily estimate carries the latest official quarter forward with the S&P 500 and
extrapolates GDP at its trailing four-quarter growth rate.
