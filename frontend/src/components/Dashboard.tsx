"use client";

import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { Monitor, Moon, Sun } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { displayName } from "@/lib/names";
import { MAX_OVERLAYS, seriesColor } from "@/lib/palette";
import { useViewState } from "@/lib/state";
import { Distribution, ForwardReturns } from "./Analytics";
import { Berkshire } from "./Berkshire";
import { DataTable } from "./DataTable";
import { GlobalComparison } from "./GlobalComparison";
import { RefreshStatus } from "./RefreshStatus";
import { MainChart, type OverlaySeries } from "./MainChart";
import { Methodology } from "./Methodology";
import { OverlayPicker, type OverlayStatus } from "./OverlayPicker";
import { useTheme } from "./Providers";
import { StatTiles } from "./StatTiles";
import { Toast, type ToastMessage } from "./Toast";
import { Card, Segmented } from "./ui";

export function Dashboard() {
  const { state, update, addOverlay, removeOverlay, toggleCountry } = useViewState();
  const { mode, pref, setPref } = useTheme();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  // "+" in the Berkshire table: add to the main chart (further down) and say so.
  const overlayFromHoldings = (symbol: string) => {
    const sym = symbol.toUpperCase();
    const viewChart = {
      label: "View chart",
      onClick: () => document.getElementById("main-chart")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    };
    const name = displayName(sym);
    if (state.overlays.some((o) => o.symbol === sym)) {
      setToast({ id: Date.now(), tone: "info", text: `${name} is already on the chart`, action: viewChart });
    } else if (state.overlays.length >= MAX_OVERLAYS) {
      setToast({ id: Date.now(), tone: "info", text: `Chart is full (${MAX_OVERLAYS} overlays). Remove one first.`, action: viewChart });
    } else {
      addOverlay(sym);
      setToast({ id: Date.now(), tone: "success", text: `Added ${name} to the chart`, action: viewChart });
    }
  };

  const indicator = useQuery({
    queryKey: ["indicator", state.method],
    queryFn: () => api.indicator(state.method),
    placeholderData: keepPreviousData,
  });

  const overlayQueries = useQueries({
    queries: state.overlays.map((o) => ({
      queryKey: ["prices", o.symbol],
      queryFn: () => api.prices(o.symbol),
      staleTime: 30 * 60_000,
      retry: false,
    })),
  });

  // Stable list of loaded overlays so the chart only rebuilds when data actually changes.
  const loadedKey = state.overlays
    .map((o, i) => `${o.symbol}:${o.slot}:${overlayQueries[i]?.dataUpdatedAt ?? 0}`)
    .join("|");
  const loaded: OverlaySeries[] = useMemo(
    () =>
      state.overlays.flatMap((o, i) => {
        const d = overlayQueries[i]?.data;
        return d ? [{ symbol: o.symbol, slot: o.slot, data: d }] : [];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadedKey],
  );

  const status: Record<string, OverlayStatus> = {};
  state.overlays.forEach((o, i) => {
    const qr = overlayQueries[i];
    status[o.symbol] = {
      loading: qr?.isLoading ?? false,
      error: qr?.error ? qr.error.message : undefined,
      source: qr?.data?.source,
      start: qr?.data?.start,
    };
  });

  const BASE_FWD = ["SP500TR", "SP500REAL", "^GSPC"];
  const fwdSymbols = [...BASE_FWD, ...loaded.map((o) => o.symbol).filter((s) => !BASE_FWD.includes(s) && s !== "CAPE" && !s.startsWith("PE_"))];
  const fwdSymbol = fwdSymbols.includes(state.fwdSymbol) ? state.fwdSymbol : "SP500TR";
  const fwd = useQuery({
    queryKey: ["fwd", state.method, fwdSymbol, state.horizon],
    queryFn: () => api.forwardReturns(state.method, fwdSymbol, state.horizon),
    placeholderData: keepPreviousData,
  });
  // The headline tile always uses the S&P 500 total return at the selected horizon.
  const fwdHeadline = useQuery({
    queryKey: ["fwd", state.method, "SP500TR", state.horizon],
    queryFn: () => api.forwardReturns(state.method, "SP500TR", state.horizon),
    placeholderData: keepPreviousData,
  });

  const data = indicator.data;
  const current = data
    ? {
        ratio: data.summary.estimate?.ratio ?? data.summary.official.ratio,
        deviation_pct: data.summary.deviation_pct,
      }
    : null;

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">BRK Holdings and Indicator</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            What Berkshire Hathaway owns and trades, and how the US stock market compares with the size of the economy
          </p>
        </div>
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Theme">
          {(
            [
              ["system", Monitor, "System theme"],
              ["light", Sun, "Light theme"],
              ["dark", Moon, "Dark theme"],
            ] as const
          ).map(([p, Icon, label]) => (
            <button
              key={p}
              role="radio"
              aria-checked={pref === p}
              aria-label={label}
              title={label}
              onClick={() => setPref(p)}
              className={`rounded-md p-1.5 ${pref === p ? "bg-[var(--wash)] text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}
            >
              <Icon size={16} aria-hidden />
            </button>
          ))}
        </div>
      </header>

      {indicator.isError && !data && (
        <Card>
          <p className="text-sm text-[var(--critical)]">
            Couldn&apos;t load the indicator: {indicator.error.message}. Is the API running on port 8000?
          </p>
        </Card>
      )}

      {!data && !indicator.isError && (
        <div className="card flex h-96 items-center justify-center text-sm text-[var(--text-muted)]">
          Loading data (the first load fetches ~100 years of history)…
        </div>
      )}

      {data && current && (
        <>
          <Berkshire indicator={data} mode={mode} onOverlay={overlayFromHoldings} />

          {/* Separates the holdings section from everything about the indicator. */}
          <section aria-labelledby="indicator-heading" className="mt-6 border-t border-[var(--border)] pt-6">
            <h2 id="indicator-heading" className="text-lg font-semibold tracking-tight">
              Buffett Indicator
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Total US stock market value relative to the size of the economy
            </p>
          </section>

          <StatTiles data={data} fwd={fwdHeadline.data} />

          {/* Filters: one row above the content they scope. */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Segmented
              label="Range"
              value={state.range}
              onChange={(v) => update({ range: v })}
              options={[
                { value: "5y", label: "5Y" },
                { value: "10y", label: "10Y" },
                { value: "25y", label: "25Y" },
                { value: "50y", label: "50Y" },
                { value: "all", label: "All" },
              ]}
            />
            <Segmented
              label="Show"
              value={state.display}
              onChange={(v) => update({ display: v })}
              options={[
                { value: "ratio", label: "Ratio", title: "Market cap / GDP, overlays in their own panes" },
                { value: "trend", label: "Vs. trend", title: "Percent above or below the long-run trend" },
                { value: "indexed", label: "Indexed", title: "Everything rebased to 100 at the left edge" },
                { value: "z", label: "σ from trend", title: "Each series as standard deviations from its own trend" },
              ]}
            />
            {(state.display === "ratio" || state.display === "trend") && (
              <Segmented
                label="Guides"
                value={state.guides}
                onChange={(v) => update({ guides: v })}
                options={[
                  { value: "bands", label: "σ bands" },
                  ...(state.display === "ratio" ? [{ value: "buffett" as const, label: "Buffett levels" }] : []),
                  { value: "none", label: "None" },
                ]}
              />
            )}
            {state.display === "ratio" && (
              <Segmented
                label="Scale"
                value={state.log ? "log" : "lin"}
                onChange={(v) => update({ log: v === "log" })}
                options={[
                  { value: "log", label: "Log" },
                  { value: "lin", label: "Linear" },
                ]}
              />
            )}
            <Segmented
              label="Denominator"
              value={state.method}
              onChange={(v) => update({ method: v })}
              options={[
                { value: "z1_gdp", label: "GDP" },
                { value: "z1_gnp", label: "GNP" },
              ]}
            />
          </div>

          <Card id="main-chart" className="scroll-mt-4">
            <div className="mb-4">
              <OverlayPicker
                overlays={state.overlays}
                colorFor={(slot) => seriesColor(mode, slot)}
                status={status}
                onAdd={addOverlay}
                onRemove={removeOverlay}
              />
            </div>
            <div className={indicator.isFetching ? "opacity-60 transition-opacity" : "transition-opacity"}>
              <MainChart
                indicator={data}
                overlays={loaded}
                display={state.display}
                range={state.range}
                log={state.log}
                guides={state.guides}
                mode={mode}
              />
            </div>
          </Card>

          <ForwardReturns
            data={fwd.data}
            current={current}
            xMode={state.fwdX}
            horizon={state.horizon}
            symbol={fwdSymbol}
            symbols={fwdSymbols}
            mode={mode}
            onChange={update}
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Distribution data={data} mode={mode} />
            <DataTable data={data} />
          </div>

          <GlobalComparison selected={state.countries} onToggle={toggleCountry} mode={mode} />

          <Methodology data={data} />
          <RefreshStatus />
        </>
      )}
      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}
