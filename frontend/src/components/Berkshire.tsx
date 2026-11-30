"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { EChartsCoreOption } from "echarts/core";
import {
  ArrowDownRight, ArrowUpRight, Gift, Loader2, Minus, Plus, Sparkles, XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { api, type BrkHolding, type BrkTrade, type IndicatorResponse } from "@/lib/api";
import { fmtDate, fmtQuarter } from "@/lib/format";
import { CHROME, type Mode, seriesColor } from "@/lib/palette";
import { EChart } from "./EChart";
import { Card, Segmented } from "./ui";

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const fmtB = (v: number) =>
  Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(1)}B`
  : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(0)}M`
  : `$${(v / 1e3).toFixed(0)}K`;
const fmtShares = (v: number) =>
  v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v.toLocaleString("en-US");

function Stat({ label, value, foot }: { label: string; value: string; foot?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="text-xs text-[var(--text-secondary)]">{label}</div>
      <div className="text-2xl font-semibold tracking-tight">{value}</div>
      {foot && <div className="text-xs text-[var(--text-muted)]">{foot}</div>}
    </div>
  );
}

function ChangeBadge({ h }: { h: BrkHolding }) {
  const base = "inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap";
  if (h.change === "new")
    return <span className={base} style={{ color: "var(--good)" }}><Sparkles size={13} aria-hidden />New</span>;
  if (h.change === "added")
    return (
      <span className={base} style={{ color: "var(--good)" }}>
        <ArrowUpRight size={13} aria-hidden />Added {h.change_pct !== null && `${h.change_pct.toFixed(0)}%`}
      </span>
    );
  if (h.change === "reduced")
    return (
      <span className={base} style={{ color: "var(--critical)" }}>
        <ArrowDownRight size={13} aria-hidden />Cut {h.change_pct !== null && `${Math.abs(h.change_pct).toFixed(0)}%`}
      </span>
    );
  if (h.change === "unchanged")
    return <span className={`${base} text-[var(--text-muted)]`}><Minus size={13} aria-hidden />Same</span>;
  return <span className="text-xs text-[var(--text-muted)]">—</span>;
}

function TradeKind({ t }: { t: BrkTrade }) {
  const base = "inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap";
  if (t.code === "P") return <span className={base} style={{ color: "var(--good)" }}><ArrowUpRight size={13} aria-hidden />Buy</span>;
  if (t.code === "S") return <span className={base} style={{ color: "var(--critical)" }}><ArrowDownRight size={13} aria-hidden />Sell</span>;
  if (t.code === "G") return <span className={`${base} text-[var(--text-secondary)]`}><Gift size={13} aria-hidden />Gift</span>;
  return <span className={`${base} text-[var(--text-secondary)]`}>{t.kind || t.code}</span>;
}

export function Berkshire({
  indicator,
  mode,
  onOverlay,
}: {
  indicator: IndicatorResponse;
  mode: Mode;
  onOverlay: (symbol: string) => void;
}) {
  const c = CHROME[mode];
  const [period, setPeriod] = useState<string | undefined>();
  const [scope, setScope] = useState<"berkshire" | "insiders">("berkshire");
  const [showAll, setShowAll] = useState(false);
  const [tradeLimit, setTradeLimit] = useState(15);

  const loadingPoll = (s?: { status: { state: string } }) => (s?.status.state === "loading" ? 5000 : false);
  const summary = useQuery({
    queryKey: ["brk", "summary"],
    queryFn: api.brkSummary,
    refetchInterval: (q) => loadingPoll(q.state.data),
  });
  const holdings = useQuery({
    queryKey: ["brk", "holdings", period ?? "latest"],
    queryFn: () => api.brkHoldings(period),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => loadingPoll(q.state.data),
  });
  const trades = useQuery({
    queryKey: ["brk", "trades", scope],
    queryFn: () => api.brkTrades(scope),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => loadingPoll(q.state.data),
  });

  const status = summary.data?.status;
  const bal = summary.data?.balance;
  const buy = summary.data?.buybacks;
  const h = holdings.data;

  // Small multiples on a shared time axis: cash share, buybacks, and the indicator.
  const option = useMemo<EChartsCoreOption | null>(() => {
    if (!bal) return null;
    const start = bal.report_date[0];
    const q = indicator.quarterly;
    const ind = q.date.map((d, i) => [d, q.ratio[i]]).filter(([d]) => (d as string) >= start);
    const bb = buy ? buy.date.map((d, i) => [d, buy.value[i] / 1e9]).filter(([d]) => (d as string) >= start) : [];
    const axisLabel = { color: c.muted, fontFamily: FONT, fontSize: 11 };
    const grids = [
      { left: 56, right: 16, top: 22, height: "26%" },
      { left: 56, right: 16, top: "41%", height: "18%" },
      { left: 56, right: 16, top: "70%", height: "22%" },
    ];
    const title = (text: string, top: string | number) => ({
      text, top, left: 56, textStyle: { color: c.secondary, fontFamily: FONT, fontSize: 12, fontWeight: 500 },
    });
    return {
      animation: false,
      title: [
        title("Cash & T-bills, % of Berkshire's total assets", 0),
        title("Share buybacks per quarter ($B)", "35%"),
        title("Buffett indicator (market cap / GDP, %)", "64%"),
      ],
      axisPointer: { link: [{ xAxisIndex: "all" }] },
      tooltip: {
        trigger: "axis",
        backgroundColor: mode === "dark" ? "#222220" : "#ffffff",
        borderColor: mode === "dark" ? "rgba(255,255,255,0.1)" : "rgba(11,11,11,0.1)",
        textStyle: { color: c.text, fontFamily: FONT, fontSize: 12 },
        axisPointer: { type: "line", lineStyle: { color: c.muted } },
      },
      grid: grids,
      xAxis: grids.map((_, i) => ({
        type: "time", gridIndex: i, min: start,
        axisLabel: { ...axisLabel, show: i === 2 },
        axisLine: { lineStyle: { color: c.axis } }, axisTick: { show: false }, splitLine: { show: false },
      })),
      yAxis: grids.map((_, i) => ({
        type: "value", gridIndex: i, splitNumber: 3, scale: i === 2,
        axisLabel: { ...axisLabel, formatter: i === 1 ? "{value}" : "{value}%" },
        splitLine: { lineStyle: { color: c.grid } },
      })),
      series: [
        {
          name: "Cash & T-bills / assets", type: "line", xAxisIndex: 0, yAxisIndex: 0, showSymbol: false,
          data: bal.report_date.map((d, i) => [d, Number(bal.cash_pct[i].toFixed(1))]),
          lineStyle: { width: 2, color: seriesColor(mode, 0) }, itemStyle: { color: seriesColor(mode, 0) },
          areaStyle: { color: seriesColor(mode, 0), opacity: 0.08 },
          tooltip: { valueFormatter: (v: number) => `${v}%` },
        },
        {
          name: "Buybacks", type: "bar", xAxisIndex: 1, yAxisIndex: 1, barMaxWidth: 10,
          data: bb.map(([d, v]) => [d, Number((v as number).toFixed(2))]),
          itemStyle: { color: seriesColor(mode, 2), borderRadius: [3, 3, 0, 0] },
          tooltip: { valueFormatter: (v: number) => `$${v}B` },
        },
        {
          name: "Buffett indicator", type: "line", xAxisIndex: 2, yAxisIndex: 2, showSymbol: false,
          data: ind, lineStyle: { width: 2, color: c.text }, itemStyle: { color: c.text },
          tooltip: { valueFormatter: (v: number) => `${v.toFixed(0)}%` },
        },
      ],
    };
  }, [bal, buy, indicator, mode, c]);

  const latestIdx = bal ? bal.report_date.length - 1 : -1;
  const bbLast4 = buy ? buy.value.slice(-4).reduce((a, b) => a + b, 0) : null;
  const rows = h?.rows ?? [];
  const shown = showAll ? rows : rows.slice(0, 15);
  const maxWeight = Math.max(1, ...rows.map((r) => r.weight));
  const tradeRows = (trades.data?.rows ?? []).filter((t) => t.date);

  return (
    <Card
      title="Berkshire Hathaway: what Buffett is doing"
      subtitle="From SEC EDGAR: 13F portfolio filings (quarterly, ~45-day lag), Form 4 trades (within 2 business days), and 10-Q/10-K balance sheets."
      actions={
        status && status.state !== "ready" ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            {status.state === "loading" && <Loader2 size={13} className="animate-spin" aria-hidden />}
            {status.state === "loading"
              ? `Loading from SEC… ${status.step}`
              : status.state === "error"
                ? `Refresh failed (${status.error}); showing cached data`
                : status.state === "disabled"
                  ? "Set SEC_USER_AGENT to enable"
                  : "Waiting to load"}
          </span>
        ) : status?.updated ? (
          <span className="text-xs text-[var(--text-muted)]">Updated {fmtDate(status.updated.slice(0, 10))}</span>
        ) : null
      }
    >
      <div className="grid grid-cols-2 gap-4 border-b border-[var(--border)] pb-4 lg:grid-cols-4">
        <Stat
          label={bal ? `Cash & T-bills · ${fmtQuarter(bal.report_date[latestIdx])}` : "Cash & T-bills"}
          value={bal ? fmtB(bal.cash_tbills[latestIdx]) : "…"}
          foot={bal ? `${bal.cash_pct[latestIdx].toFixed(0)}% of total assets` : undefined}
        />
        <Stat
          label={h?.period ? `13F stock portfolio · ${fmtQuarter(h.period)}` : "13F stock portfolio"}
          value={h?.total_value ? fmtB(h.total_value) : "…"}
          foot={h?.rows.length ? `${h.rows.length} positions (US-listed only)` : undefined}
        />
        <Stat
          label="Buybacks · last 4 quarters"
          value={bbLast4 !== null ? fmtB(bbLast4) : "…"}
          foot={buy ? `latest quarter ${fmtB(buy.value[buy.value.length - 1])}` : undefined}
        />
        <Stat
          label="Buffett indicator now"
          value={`${(indicator.summary.estimate?.ratio ?? indicator.summary.official.ratio).toFixed(0)}%`}
          foot="for comparison with the cash pile"
        />
      </div>

      {option && (
        <div className="border-b border-[var(--border)] py-4">
          <EChart option={option} height={460} ariaLabel="Berkshire cash share, buybacks and the Buffett indicator over time" />
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            T-bills are reported separately from 2016 on; earlier cash figures exclude them.
          </p>
        </div>
      )}

      <div className="grid gap-6 pt-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Portfolio (13F)</h3>
            {h && h.periods.length > 0 && (
              <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                Quarter
                <select
                  value={h.period ?? ""}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--text-primary)]"
                >
                  {h.periods.map((p) => (
                    <option key={p} value={p}>{fmtQuarter(p)}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">{status?.state === "loading" ? "Loading…" : "No 13F data yet."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="tabular w-full text-sm">
                <thead className="text-xs text-[var(--text-secondary)]">
                  <tr className="border-b border-[var(--border)] text-right">
                    <th className="py-2 text-left font-medium">Company</th>
                    <th className="py-2 text-left font-medium">Weight</th>
                    <th className="py-2 font-medium">Value</th>
                    <th className="hidden py-2 font-medium sm:table-cell">Shares</th>
                    <th className="py-2 pl-3 text-left font-medium">vs. {h?.prev_period ? fmtQuarter(h.prev_period) : "prior"}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={`${r.cusip}${r.put_call}`} className="border-b border-[var(--border)] last:border-0">
                      <td className="max-w-48 py-1.5 pr-2">
                        <div className="flex items-center gap-1.5">
                          {r.ticker && (
                            <button
                              onClick={() => onOverlay(r.ticker)}
                              title={`Overlay ${r.ticker} on the main chart`}
                              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--wash)] hover:text-[var(--text-primary)]"
                            >
                              <Plus size={12} aria-label={`Overlay ${r.ticker}`} />
                            </button>
                          )}
                          <span className="font-medium">{r.ticker || r.issuer}</span>
                          {r.put_call && <span className="text-xs text-[var(--text-muted)]">{r.put_call}</span>}
                          {r.late_disclosed && (
                            <span className="text-[10px] text-[var(--text-muted)]" title="Disclosed later via amendment (confidential treatment)">late</span>
                          )}
                        </div>
                        {r.ticker && <div className="truncate pl-5 text-xs text-[var(--text-muted)]">{r.issuer}</div>}
                      </td>
                      <td className="w-32 py-1.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 rounded-sm bg-[var(--wash)]">
                            <div
                              className="h-2 rounded-sm"
                              style={{ width: `${(r.weight / maxWeight) * 100}%`, background: seriesColor(mode, 0) }}
                            />
                          </div>
                          <span className="w-10 text-right text-xs">{r.weight.toFixed(1)}%</span>
                        </div>
                      </td>
                      <td className="py-1.5 text-right">{fmtB(r.value)}</td>
                      <td className="hidden py-1.5 text-right text-[var(--text-secondary)] sm:table-cell">{fmtShares(r.shares)}</td>
                      <td className="py-1.5 pl-3"><ChangeBadge h={r} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > 15 && (
                <button onClick={() => setShowAll((v) => !v)} className="mt-2 text-xs text-[var(--accent)] hover:underline">
                  {showAll ? "Show top 15" : `Show all ${rows.length} positions`}
                </button>
              )}
              {h && h.exited.length > 0 && (
                <div className="mt-3 text-xs text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1 font-medium" style={{ color: "var(--critical)" }}>
                    <XCircle size={13} aria-hidden /> Sold out:
                  </span>{" "}
                  {h.exited.map((e) => `${e.ticker || e.issuer} (${fmtB(e.prev_value)})`).join(", ")}
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Insider filings (Form 4)</h3>
            <Segmented
              label=""
              value={scope}
              onChange={(v) => { setScope(v); setTradeLimit(15); }}
              options={[
                { value: "berkshire", label: "Berkshire's trades", title: "Berkshire buying/selling companies it owns 10%+ of" },
                { value: "insiders", label: "Insiders in BRK", title: "Directors and officers trading Berkshire stock" },
              ]}
            />
          </div>
          {tradeRows.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">{status?.state === "loading" ? "Loading…" : "No filings."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="tabular w-full text-sm">
                <thead className="text-xs text-[var(--text-secondary)]">
                  <tr className="border-b border-[var(--border)] text-right">
                    <th className="py-2 text-left font-medium">Date</th>
                    <th className="py-2 text-left font-medium">{scope === "berkshire" ? "Company" : "Insider"}</th>
                    <th className="py-2 pl-2 text-left font-medium">Type</th>
                    <th className="py-2 font-medium">Shares</th>
                    <th className="py-2 font-medium">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {tradeRows.slice(0, tradeLimit).map((t, i) => (
                    <tr key={`${t.filing_date}-${i}`} className="border-b border-[var(--border)] last:border-0">
                      <td className="py-1.5 whitespace-nowrap text-[var(--text-secondary)]">{t.date}</td>
                      <td className="max-w-40 truncate py-1.5" title={scope === "berkshire" ? t.issuer_name : `${t.owner} · ${t.role}`}>
                        {scope === "berkshire" ? (t.issuer_symbol || t.issuer_name) : t.owner}
                        {scope === "insiders" && <div className="truncate text-xs text-[var(--text-muted)]">{t.role}</div>}
                      </td>
                      <td className="py-1.5 pl-2"><TradeKind t={t} /></td>
                      <td className="py-1.5 text-right">{fmtShares(t.shares)}</td>
                      <td className="py-1.5 text-right">{t.amount ? fmtB(t.amount) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {tradeRows.length > tradeLimit && (
                <button onClick={() => setTradeLimit((n) => n + 25)} className="mt-2 text-xs text-[var(--accent)] hover:underline">
                  Show more ({tradeRows.length - tradeLimit} older)
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
