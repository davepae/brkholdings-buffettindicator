# BRK Holdings and Indicator

A local web app that tracks what Berkshire Hathaway owns and trades, alongside the
[Buffett indicator](https://en.wikipedia.org/wiki/Buffett_indicator) (US corporate equities ÷ GDP)
with stock/index overlays and valuation analytics.

![BRK Holdings and Indicator: Berkshire's cash pile, buybacks, 13F portfolio and Form 4 trades](docs/screenshot.png)

## Quick start

Requires [`uv`](https://docs.astral.sh/uv/), Node LTS (e.g. via [`fnm`](https://github.com/Schniz/fnm)) and [`pnpm`](https://pnpm.io/).

```sh
git clone https://github.com/davepae/brkholdings-buffettindicator.git
cd brkholdings-buffettindicator
(cd frontend && pnpm install)
# add your API keys (see below), then:
./dev.sh          # API on :8000, web app on http://localhost:3000
```

Check that the keys were picked up: http://localhost:8000/api/health shows
`"fmp_key": true` and `"alpaca_keys": true`.

## API keys

FRED, Shiller and World Bank data need no key. Everything else uses free accounts:

| Variable | Needed for | Without it |
|---|---|---|
| `FMP_KEY` | Index and stock prices, the daily indicator estimate, overlays, P/E | No daily estimate or overlays; the quarterly indicator still works |
| `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` | ETFs and other symbols FMP's free plan refuses (VTI, QQQ, BRK.B…) | Those symbols can't be overlaid |
| `SEC_USER_AGENT` | Berkshire section and stock P/E (SEC EDGAR) | Berkshire section is disabled |

### Financial Modeling Prep (FMP)

1. Sign up for the free plan at [financialmodelingprep.com](https://site.financialmodelingprep.com/).
2. Copy your API key from the dashboard.
3. Set it as `FMP_KEY`.

The free plan allows about 250 requests a day and covers major indices (^GSPC, ^IXIC, ^DJI)
and most large US stocks, but not most ETFs. The app caches prices for 12 hours and
refreshes the S&P 500 incrementally, so normal use stays well inside the limit.

### Alpaca

1. Create a free account at [alpaca.markets](https://alpaca.markets/). A paper-trading
   account is enough; no funding is needed.
2. In the dashboard, generate API keys (Key ID and Secret Key). The secret is shown only once.
3. Set them as `ALPACA_KEY_ID` and `ALPACA_SECRET_KEY` (the standard `APCA_API_KEY_ID` /
   `APCA_API_SECRET_KEY` names also work).

Alpaca's free market data covers US stocks and ETFs from 2016 on, with no indices. The app
uses FMP first and falls back to Alpaca only when FMP refuses a symbol.

### SEC EDGAR

SEC EDGAR has no key, but it requires every request to identify the requester. Set
`SEC_USER_AGENT` to a contact email; it is sent only to the SEC, in the User-Agent header.

### Where to put them

Either export them in your shell profile (`dev.sh` sources `~/.zshenv`):

```sh
# ~/.zshenv
export FMP_KEY=...
export ALPACA_KEY_ID=...
export ALPACA_SECRET_KEY=...
export SEC_USER_AGENT=you@example.com
```

or copy `.env.example` to `.env` in the repo root and fill it in. `.env` is gitignored;
never commit real keys. Shell variables take precedence over `.env`.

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
All downloaded data is cached under `data/` (gitignored).

Not investment advice.
