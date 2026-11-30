# Session handoff

Notes for picking this project up in a future session. Last updated 2026-11-30.
The project is in a finished, working state. Everything is committed and pushed to `main`.

## What this is

**BRK Holdings and Indicator**: a local web app with two sections.

1. **Berkshire Hathaway** (top of page): 13F portfolio with quarter-over-quarter changes,
   Form 4 trades (Berkshire's own trades and insiders in BRK), cash and T-bills as a share
   of total assets, and buybacks. All data comes from SEC EDGAR.
2. **Buffett Indicator**: US corporate equities ÷ GDP, with:
   - a daily estimate and a log-linear trend with ±1σ/±2σ bands;
   - stock, index and P/E overlays in four display modes;
   - a forward-return regression, a history histogram and a quarterly table;
   - a World Bank country comparison.

Run it with `./dev.sh` (API on :8000, web on :3000). See `README.md` for setup and keys.

## Architecture

```
backend/  Python 3.13 (uv) · FastAPI · Polars · DuckDB + Parquet cache in data/
  src/buffett_api/
    api.py           HTTP endpoints (/api/indicator, /prices, /search, /forward-returns,
                     /global, /berkshire/{summary,holdings,trades}, /health)
    scheduler.py     background refresh every 6h (started in the FastAPI lifespan)
    service.py       builds indicator payloads (15-min in-memory cache)
    indicator.py     ratio, trend fit, bands, daily estimate
    analytics.py     forward returns + regressions, log-trend z-scores
    fundamentals.py  per-stock trailing P/E (SEC EPS + FMP prices)
    berkshire.py     13F / Form 4 / balance sheet / buybacks, incremental parquet caches
    data.py          cached access + price routing; store.py = DuckDB cache
    sources/         fred, fmp, alpaca, shiller, worldbank, sec
frontend/ Next.js 16 (Turbopack, cacheComponents) · React 19 · Tailwind 4 · TanStack Query
  src/components/    Dashboard (page composition), Berkshire, MainChart (Lightweight
                     Charts v5), Analytics + GlobalComparison (ECharts 6), Toast, …
  src/lib/           api.ts (types/fetchers), state.ts (view state in the URL),
                     names.ts (friendly names, PE_ symbols), palette.ts, format.ts
```

The frontend proxies `/api/*` to the backend via a rewrite in `next.config.ts`.

## Running and checking

- Run: `./dev.sh` (sources `~/.zshenv` for keys).
- Backend tests: `cd backend && uv run pytest` (6 tests).
- Backend lint: `uv run ruff check src tests`.
- Frontend checks: `cd frontend && npx tsc --noEmit && pnpm lint`.
- Data refresh report: `cd backend && uv run python -m buffett_api.ingest`.
- Visual checks were done with headless Playwright scripts kept outside the repo. Nothing
  in the repo depends on them.

## Keys (environment variable names only)

`FMP_KEY`, `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY`, `SEC_USER_AGENT`. They can live in `~/.zshenv`
or in a root `.env` file (gitignored); shell variables win over `.env`. Never commit values.
`SEC_USER_AGENT` is the owner's contact email and may only be sent to SEC EDGAR.

## Data-source facts learned the hard way

- **FMP free plan:**
  - Max 5,000 rows per request, so the client pages backwards with `to=`.
  - Indices work (^GSPC back to 1927); most ETFs (VTI, QQQ) and BRK-B return 402.
  - Dividend-adjusted prices work for stocks but not indices.
  - Fundamentals return only 5 periods; 13F and insider endpoints are paid only.
  - About 250 requests a day. Ticker search also spends quota.
- **Alpaca free plan:** stocks and ETFs only, from 2016, no indices. Used only as a
  fallback when FMP refuses a symbol (FMP is primary).
- **FRED:** the public `fredgraph.csv` endpoint needs no key. Z.1 equities series is
  `NCBEILQ027S` ($M, end of quarter); GDP and GNP are $B SAAR. Quarters are re-dated to
  quarter end.
- **Shiller (`ie_data.xls`):** the download URL changes on each update. It is discovered by
  scraping shillerdata.com; the page links it without `https:`. The old Yale URL is stale.
  Parse with `xlrd`.
- **SEC EDGAR:**
  - Requests need a User-Agent with a contact; stay under 10 requests/second.
  - **Berkshire's T-bills** are tagged `brka:USTreasuryBills` with business-segment
    dimensions, so they're missing from `companyfacts`. They're summed per segment from
    each filing's XBRL instance file (about 8 MB each).
  - Context tags may or may not have an `xbrli:` prefix.
  - **13F values** are in $ thousands for filings before 2023-01-03 and in dollars after.
  - `13F-HR/A` amendments are merged: NEW HOLDINGS are added, RESTATEMENT replaces.
  - **Form 4** raw XML: strip the `xsl…/` prefix from `primaryDocument`.
- **P/E:**
  - Each EPS fact is on the share basis of its *filing* date. Divide only by splits after
    that filing; prior periods are already restated.
  - A value applies from the *first* time it was filed, using the latest restated number.
    Getting either wrong caused real bugs (P/E around 490 for NVDA).
- **OpenFIGI** (CUSIP → ticker): 10 jobs per request and about 25 requests a minute without
  a key. It retries with backoff on 429. About 22 delisted CUSIPs still have no ticker
  (expected).
- **DuckDB** allows one writing process at a time. `store.connect()` retries for about 10s.
- **zsh:** `HOST` is a built-in variable (the machine hostname), so never use it as a
  script variable.

Verified reference numbers:

| Check | Value |
|---|---|
| Indicator, 1968 | 87.1% |
| Indicator, 1982 | 32.2% |
| Indicator, Q1 2000 | 162.6% |
| Berkshire cash + T-bills, YE 2016 | $86B |
| Berkshire cash + T-bills, Q3 2021 | $149B |
| Berkshire cash + T-bills, Q3 2025 | $382B |
| Deviation-from-trend fit vs. 10-yr S&P total return | R² ≈ 0.62 |

## Decisions (and why)

- **FMP primary, Alpaca fallback.** The owner's preference. FMP gives full history in one
  source, so no joining of series is needed.
- **No dual-axis charts.** Overlays use separate panes, indexed-to-100, or σ-from-trend.
- **Trend-relative view is the default lens.** The ratio drifts up about 1.8% a year, so
  fixed thresholds mislead. Buffett's 80%/200% levels are an optional guide.
- **No production mode.** A `prod.sh` on ports 8001/3001 (separate `data-prod/` and
  `.next-prod`) was built and then reverted as too complex. It's in git history if needed.
- **No auto-refresh of the open page.** Data only changes every 6 hours; reloading is enough.
- **Theme is read via `useSyncExternalStore` inside the consuming component, not React
  context.** Context caused hydration mismatches for content inside Suspense.
- **The commit author email is the GitHub noreply address.** History was rewritten before
  the first push to remove a hostname email and the accidentally committed `data/` cache.

## Backlog (not started)

**Future plan:**
- Rewrite the Python backend into Next.js route handlers, with `instrumentation.ts` for the
  scheduler, so the app runs as one process. It's large (about 1,500 lines of Python,
  including SEC/XBRL parsing) and doesn't remove the need for something to be running.

**Fixes suggested but not chosen yet:**
1. `dev.sh`'s web server listens on all interfaces (`*:3000`), so the app and its `/api`
   proxy, which spends FMP quota, are reachable on the local network. Fix: bind to
   127.0.0.1.
2. Ticker search uses FMP quota. Fix: search the cached SEC `company_tickers.json` instead.
3. The Berkshire portfolio table overflows at phone width (390px).
4. No tests for SEC parsing or P/E. Add regression tests with small fixture filings.
5. Form 4 table: group by company and day.
6. Main chart: monthly Shiller data before 1947 looks compressed next to daily data
   (Lightweight Charts spaces by point count).
7. Optional LaunchAgent is documented in the README but not installed.

## Local-only state (not in git)

- `data/`: the cache, regenerated automatically. The first Berkshire backfill downloads
  about 300 MB of SEC filings.
- `.env`: optional keys file.
- A `pre-publish-backup` tag and `refs/original/` from the history rewrite; safe to delete.
