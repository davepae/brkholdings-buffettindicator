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

### Keep `dev.sh` running

`./dev.sh` starts both halves of the app: the Python API (which fetches and refreshes all
data) and the Next.js web page. **The app only works while it is running.**

- Stop it (Ctrl-C, closing the terminal, logging out or restarting your Mac) and
  http://localhost:3000 stops loading.
- Data refreshes (every 6 hours) only happen while it runs. Nothing updates in between;
  the next start refreshes everything right away and catches up.
- An open browser tab doesn't update itself. Reload the page to see newly refreshed data
  (the footer shows when data was last refreshed).

#### Optional (macOS): run it in the background with a LaunchAgent

A LaunchAgent starts `dev.sh` when you log in, restarts it if it crashes, and keeps it
running without a terminal window. Skip this if you're happy starting `./dev.sh` yourself.

Stop any `./dev.sh` you're running in a terminal first (both use ports 3000 and 8000).
Then, from the repo folder:

```sh
cat > ~/Library/LaunchAgents/com.brkholdings.dev.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>              <string>com.brkholdings.dev</string>
  <key>ProgramArguments</key>   <array><string>$PWD/dev.sh</string></array>
  <key>WorkingDirectory</key>   <string>$PWD</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key>          <true/>
  <key>KeepAlive</key>          <true/>
  <key>StandardOutPath</key>    <string>$HOME/Library/Logs/brkholdings.log</string>
  <key>StandardErrorPath</key>  <string>$HOME/Library/Logs/brkholdings.log</string>
</dict>
</plist>
EOF
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.brkholdings.dev.plist
```

`$PWD` and `$HOME` are filled in when you run the command, so run it from the repo folder.
The PATH assumes tools installed with Homebrew; API keys come from `~/.zshenv` as usual
(keys in `.env` also work).

| Task | Command |
|---|---|
| See the logs | `tail -f ~/Library/Logs/brkholdings.log` |
| Restart (e.g. after `git pull`) | `launchctl kickstart -k gui/$(id -u)/com.brkholdings.dev` |
| Stop and remove | `launchctl bootout gui/$(id -u)/com.brkholdings.dev && rm ~/Library/LaunchAgents/com.brkholdings.dev.plist` |

It still runs in development mode, which uses more memory than a production build, and
it stops while your Mac is asleep or logged out.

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

## Prerequisites

Versions are the ones this project was built and tested with; newer versions should work.

### System tools (install these yourself)

| Tool | Version | Purpose | Install (macOS) |
|---|---|---|---|
| macOS or Linux | — | `dev.sh` is a zsh script (zsh is the macOS default shell) | — |
| [Git](https://git-scm.com/) | 2.54 | Clone the repo | `xcode-select --install` or `brew install git` |
| [Homebrew](https://brew.sh/) | any | Optional; easiest way to install the tools below | see brew.sh |
| [uv](https://docs.astral.sh/uv/) | 0.13 | Python package and project manager; downloads Python 3.13 automatically | `brew install uv` |
| [fnm](https://github.com/Schniz/fnm) | 1.39 | Node.js version manager (any way of installing Node works) | `brew install fnm`, then `fnm install --lts` |
| [Node.js](https://nodejs.org/) | 26 LTS | Runs the Next.js frontend | via fnm |
| [pnpm](https://pnpm.io/) | 12.23 | Frontend package manager | `brew install pnpm` |

If you use fnm, add `eval "$(fnm env --use-on-cd)"` to `~/.zshrc` so `node` is on your PATH.

### Accounts and keys

| Service | Cost | Used for |
|---|---|---|
| [Financial Modeling Prep](https://site.financialmodelingprep.com/) | Free plan | Index and stock prices |
| [Alpaca](https://alpaca.markets/) | Free paper-trading account | ETF prices FMP's free plan refuses |
| [SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) | Free, no account | Berkshire filings and company EPS; needs only a contact email |

See [API keys](#api-keys) for setup. These public sources need nothing:
[FRED](https://fred.stlouisfed.org/), [Shiller data](https://shillerdata.com/),
[World Bank](https://data.worldbank.org/) and [OpenFIGI](https://www.openfigi.com/) (CUSIP → ticker).

### Backend (installed automatically by `uv`)

| Package | Version | Purpose |
|---|---|---|
| Python | 3.13 | Runtime (pinned in `backend/.python-version`) |
| [FastAPI](https://fastapi.tiangolo.com/) | 0.165 | HTTP API |
| [Uvicorn](https://www.uvicorn.org/) | 0.55 | ASGI server |
| [Polars](https://pola.rs/) | 2.2 | Data transforms |
| [DuckDB](https://duckdb.org/) | 2.0 | Local time-series cache |
| [PyArrow](https://arrow.apache.org/docs/python/) | 26.0 | Parquet cache files |
| [NumPy](https://numpy.org/) | 2.5 | Trend fits and regressions |
| [HTTPX](https://www.python-httpx.org/) | 0.29 | HTTP client for data sources |
| [pydantic-settings](https://docs.pydantic.dev/latest/concepts/pydantic_settings/) | 2.16 | Config from environment / `.env` |
| [xlrd](https://xlrd.readthedocs.io/) | 2.0 | Reads Shiller's `.xls` file |
| [pytest](https://pytest.org/), [Ruff](https://docs.astral.sh/ruff/) | 9.2, 0.17 | Tests and linting (dev only) |

### Frontend (installed by `pnpm install`)

| Package | Version | Purpose |
|---|---|---|
| [Next.js](https://nextjs.org/) | 16.4 (Turbopack) | App framework and dev server; proxies `/api` to the backend |
| [React](https://react.dev/) | 19.3 | UI |
| [TypeScript](https://www.typescriptlang.org/) | 5.9 | Types |
| [Tailwind CSS](https://tailwindcss.com/) | 4.3 | Styling |
| [TanStack Query](https://tanstack.com/query) | 5.108 | Data fetching and caching |
| [Lightweight Charts](https://www.tradingview.com/lightweight-charts/) | 5.3 | Main time-series chart with panes |
| [Apache ECharts](https://echarts.apache.org/) | 6.1 | Scatter, histogram, bar and small-multiple charts |
| [Lucide](https://lucide.dev/) | 1.84 | Icons |
| [ESLint](https://eslint.org/) | 9.39 | Linting (dev only) |

### Disk and network

- About 1 GB for dependencies (`frontend/node_modules`, Python environment).
- The first Berkshire load downloads ~300 MB of SEC filings; only parsed results are kept
  (the `data/` cache is around 10 MB).
- Ports 3000 (web) and 8000 (API) must be free.
