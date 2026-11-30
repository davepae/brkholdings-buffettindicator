"use client";

import type { EChartsCoreOption } from "echarts/core";
import { useMemo } from "react";
import type { ForwardReturnsResponse, IndicatorResponse } from "@/lib/api";
import { fmtQuarter, fmtSigned, ordinal } from "@/lib/format";
import { displayName } from "@/lib/names";
import { CHROME, type Mode, seriesColor, withAlpha } from "@/lib/palette";
import { EChart } from "./EChart";
import { Card, Segmented } from "./ui";

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

function axisStyle(mode: Mode) {
  const c = CHROME[mode];
  return {
    axisLine: { lineStyle: { color: c.axis } },
    axisTick: { show: false },
    axisLabel: { color: c.muted, fontFamily: FONT, fontSize: 11 },
    splitLine: { lineStyle: { color: c.grid } },
    nameTextStyle: { color: c.secondary, fontFamily: FONT, fontSize: 11 },
  };
}

function tooltipStyle(mode: Mode) {
  const c = CHROME[mode];
  return {
    backgroundColor: mode === "dark" ? "#222220" : "#ffffff",
    borderColor: mode === "dark" ? "rgba(255,255,255,0.1)" : "rgba(11,11,11,0.1)",
    textStyle: { color: c.text, fontFamily: FONT, fontSize: 12 },
    extraCssText: "border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.12);",
  };
}

function returnKind(symbol: string): string {
  if (symbol === "SP500TR") return "total return";
  if (symbol === "SP500REAL") return "real total return";
  return symbol.startsWith("^") ? "price return" : "return";
}

function returnNote(symbol: string): string {
  if (symbol === "SP500TR") return "Dividends reinvested (Shiller monthly data, since 1871).";
  if (symbol === "SP500REAL") return "Dividends reinvested, after CPI inflation (Shiller).";
  if (symbol.startsWith("^")) return "Price return only (dividends excluded).";
  return "Dividend-adjusted where the data provider allows.";
}

export function ForwardReturns({
  data,
  current,
  xMode,
  horizon,
  symbol,
  symbols,
  mode,
  onChange,
}: {
  data: ForwardReturnsResponse | undefined;
  current: { ratio: number; deviation_pct: number };
  xMode: "deviation" | "ratio";
  horizon: 5 | 10;
  symbol: string;
  symbols: string[];
  mode: Mode;
  onChange: (p: { fwdX?: "deviation" | "ratio"; horizon?: 5 | 10; fwdSymbol?: string }) => void;
}) {
  const c = CHROME[mode];
  const fit = data?.fits ? (xMode === "deviation" ? data.fits.deviation : data.fits.log_ratio) : null;
  const curX = xMode === "deviation" ? current.deviation_pct : current.ratio;

  const option = useMemo<EChartsCoreOption | null>(() => {
    if (!data) return null;
    const p = data.points;
    const xs = xMode === "deviation" ? p.deviation_pct : p.ratio;
    const pts = xs.map((x, i) => [x, p.ann_return[i], p.date[i]]);
    const xMin = Math.min(...xs, curX);
    const xMax = Math.max(...xs, curX);
    const line: number[][] = [];
    if (fit) {
      for (let k = 0; k <= 40; k++) {
        const x = xMin + ((xMax - xMin) * k) / 40;
        const fx = xMode === "deviation" ? x : Math.log(x);
        line.push([x, fit.intercept + fit.slope * fx]);
      }
    }
    const ax = axisStyle(mode);
    return {
      animation: false,
      grid: { left: 48, right: 16, top: 16, bottom: 44 },
      tooltip: {
        ...tooltipStyle(mode),
        trigger: "item",
        formatter: (prm: { seriesName: string; value: [number, number, string] }) => {
          const [x, y, d] = prm.value;
          if (prm.seriesName !== "points") return "";
          const xl = xMode === "deviation" ? `${fmtSigned(x, 0)} vs trend` : `${x.toFixed(0)}% of GDP`;
          return `<div style="color:${c.muted}">${fmtQuarter(d)}</div><b>${fmtSigned(y, 1)}/yr</b> next ${horizon} yrs<br/><span style="color:${c.secondary}">${xl}</span>`;
        },
      },
      xAxis: {
        type: xMode === "ratio" ? "log" : "value",
        name: xMode === "deviation" ? "Deviation from trend at start (%)" : "Market cap / GDP at start (%, log)",
        nameLocation: "middle",
        nameGap: 28,
        scale: true,
        ...ax,
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        name: `Annualized ${horizon}-yr ${returnKind(symbol)} (%)`,
        nameLocation: "middle",
        nameGap: 34,
        ...ax,
      },
      series: [
        {
          name: "points",
          type: "scatter",
          data: pts,
          symbolSize: 8,
          itemStyle: { color: withAlpha(seriesColor(mode, 0), 0.7), borderColor: c.surface, borderWidth: 1 },
          emphasis: { scale: 1.6, itemStyle: { color: seriesColor(mode, 0) } },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: c.text, type: "dashed", width: 1 },
            label: { color: c.text, fontFamily: FONT, formatter: "Today", position: "end" },
            data: [{ xAxis: curX }],
          },
        },
        ...(fit
          ? [
              {
                name: "fit",
                type: "line",
                data: line,
                showSymbol: false,
                silent: true,
                lineStyle: { color: c.secondary, width: 2 },
                tooltip: { show: false },
              },
              {
                name: "today",
                type: "scatter",
                data: [[curX, fit.implied_now, "today"]],
                symbol: "diamond",
                symbolSize: 14,
                itemStyle: { color: c.text, borderColor: c.surface, borderWidth: 2 },
                tooltip: { show: false },
                z: 5,
              },
            ]
          : []),
      ],
    };
  }, [data, xMode, curX, fit, horizon, mode, c, symbol]);

  return (
    <Card
      title="Does valuation predict returns?"
      subtitle={`Each dot is a quarter: the indicator then vs. the ${displayName(symbol)} annualized ${returnKind(symbol)} over the following ${horizon} years.`}
      actions={
        <>
          <Segmented
            label="X axis"
            value={xMode}
            onChange={(v) => onChange({ fwdX: v })}
            options={[
              { value: "deviation", label: "Vs. trend" },
              { value: "ratio", label: "Raw ratio" },
            ]}
          />
          <Segmented
            label="Horizon"
            value={horizon}
            onChange={(v) => onChange({ horizon: v })}
            options={[
              { value: 5, label: "5y" },
              { value: 10, label: "10y" },
            ]}
          />
          {symbols.length > 1 && (
            <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
              Asset
              <select
                value={symbol}
                onChange={(e) => onChange({ fwdSymbol: e.target.value })}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--text-primary)]"
              >
                {symbols.map((s) => (
                  <option key={s} value={s}>
                    {displayName(s)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_220px]">
        <div className={data ? "" : "opacity-50"}>
          {option ? (
            <EChart option={option} height={340} ariaLabel="Scatter of valuation versus subsequent returns" />
          ) : (
            <div className="h-[340px]" />
          )}
        </div>
        <dl className="grid grid-cols-2 content-start gap-x-4 gap-y-3 text-sm lg:grid-cols-1">
          {fit && data ? (
            <>
              <div>
                <dt className="text-xs text-[var(--text-secondary)]">Implied from today</dt>
                <dd className="text-2xl font-semibold">{fmtSigned(fit.implied_now, 1)}/yr</dd>
                <dd className="text-xs text-[var(--text-muted)]">±{fit.resid_sd.toFixed(1)}pp typical miss</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--text-secondary)]">Fit (R²)</dt>
                <dd className="text-2xl font-semibold">{fit.r2.toFixed(2)}</dd>
                <dd className="text-xs text-[var(--text-muted)]">
                  {Math.round(fit.r2 * 100)}% of return variation explained
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--text-secondary)]">Sample</dt>
                <dd className="font-medium">{data.points.date.length} quarters</dd>
                <dd className="text-xs text-[var(--text-muted)]">
                  {data.points.date.length ? `${fmtQuarter(data.points.date[0])} → ${fmtQuarter(data.points.date.at(-1)!)}` : ""}
                </dd>
              </div>
              <p className="col-span-2 text-xs leading-relaxed text-[var(--text-muted)] lg:col-span-1">
                {returnNote(symbol)} A fit is not a forecast; overlapping windows overstate confidence.
              </p>
            </>
          ) : data ? (
            <p className="col-span-2 text-xs text-[var(--text-muted)]">
              Not enough history for {symbol} at a {horizon}-year horizon.
            </p>
          ) : null}
        </dl>
      </div>
    </Card>
  );
}

export function Distribution({ data, mode }: { data: IndicatorResponse; mode: Mode }) {
  const c = CHROME[mode];
  const cur = data.summary.estimate?.ratio ?? data.summary.official.ratio;
  const option = useMemo<EChartsCoreOption>(() => {
    const width = 10;
    const vals = data.quarterly.ratio;
    const max = Math.ceil(Math.max(...vals, cur) / width) * width;
    const bins: { lo: number; n: number }[] = [];
    for (let lo = 0; lo < max; lo += width) bins.push({ lo, n: 0 });
    for (const v of vals) bins[Math.min(Math.floor(v / width), bins.length - 1)].n++;
    const curBin = Math.min(Math.floor(cur / width), bins.length - 1);
    const ax = axisStyle(mode);
    return {
      animation: false,
      grid: { left: 36, right: 12, top: 24, bottom: 40 },
      tooltip: {
        ...tooltipStyle(mode),
        trigger: "item",
        formatter: (p: { dataIndex: number; value: number }) => {
          const b = bins[p.dataIndex];
          return `<b>${p.value} quarters</b><br/><span style="color:${c.secondary}">${b.lo}–${b.lo + width}% of GDP</span>`;
        },
      },
      xAxis: {
        type: "category",
        data: bins.map((b) => `${b.lo}`),
        name: "Market cap / GDP (%)",
        nameLocation: "middle",
        nameGap: 26,
        ...ax,
        axisLabel: { ...ax.axisLabel, interval: 4 },
      },
      yAxis: { type: "value", ...ax, minInterval: 1 },
      series: [
        {
          type: "bar",
          barCategoryGap: 2,
          data: bins.map((b, i) => ({
            value: b.n,
            itemStyle: {
              color: i === curBin ? c.text : seriesColor(mode, 0),
              borderRadius: [4, 4, 0, 0],
            },
          })),
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: c.text, type: "dashed", width: 1 },
            label: { color: c.text, fontFamily: FONT, formatter: `Now ${cur.toFixed(0)}%` },
            data: [{ xAxis: `${bins[curBin].lo}` }],
          },
        },
      ],
    };
  }, [data, cur, mode, c]);

  return (
    <Card
      title="Where today sits in history"
      subtitle={`Quarterly readings since ${data.summary.history_start.slice(0, 4)}. Today is the ${ordinal(data.summary.percentile)} percentile.`}
    >
      <EChart option={option} height={260} ariaLabel="Histogram of historical indicator readings" />
    </Card>
  );
}
