"use client";

import {
  BaselineSeries,
  ColorType,
  CrosshairMode,
  createChart,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import type { IndicatorResponse, PriceResponse } from "@/lib/api";
import { fmtDate, fmtSigned } from "@/lib/format";
import { displayName } from "@/lib/names";
import { CHROME, DIVERGING, type Mode, seriesColor, withAlpha } from "@/lib/palette";
import type { Display, Guides, Range } from "@/lib/state";
import { LineKey } from "./ui";

export interface OverlaySeries {
  symbol: string;
  slot: number;
  data: PriceResponse;
}

interface Props {
  indicator: IndicatorResponse;
  overlays: OverlaySeries[];
  display: Display;
  range: Range;
  log: boolean;
  guides: Guides;
  mode: Mode;
}

type Fmt = (v: number) => string;
interface Registered {
  name: string;
  color: string;
  dashed?: boolean;
  fmt: Fmt;
  inTooltip: boolean;
}
interface TipState {
  x: number;
  y: number;
  width: number;
  date: string;
  rows: TooltipRow[];
}
interface TooltipRow {
  name: string;
  color: string;
  dashed?: boolean;
  text: string;
}

const RANGE_YEARS: Record<Exclude<Range, "all">, number> = { "5y": 5, "10y": 10, "25y": 25, "50y": 50 };
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const pts = (dates: string[], values: number[]) => {
  const out: { time: Time; value: number }[] = [];
  for (let i = 0; i < dates.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) out.push({ time: dates[i] as Time, value: v });
  }
  return out;
};

const pct: Fmt = (v) => `${v.toFixed(1)}%`;
const sigma: Fmt = (v) => fmtSigned(v, 2, "σ");
const price: Fmt = (v) =>
  v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toFixed(v < 10 ? 3 : 2);

function ratioFmt(symbol: string): Fmt {
  if (symbol === "CAPE") return (v) => v.toFixed(1);
  if (symbol.startsWith("PE_")) return (v) => `${v.toFixed(1)}×`;
  return price;
}

function shiftYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-");
  return `${Number(y) - years}-${m}-${d}`;
}

export function MainChart({ indicator, overlays, display, range, log, guides, mode }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const savedRange = useRef<{ from: Time; to: Time } | null>(null);
  const lastRangeKey = useRef<Range | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);

  const paneMode = display === "ratio" || display === "trend";
  const height = 440 + (paneMode ? overlays.length * 150 : 0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const c = CHROME[mode];
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: c.surface },
        textColor: c.secondary,
        fontFamily: FONT,
        fontSize: 11,
        attributionLogo: false,
        panes: { separatorColor: c.grid, separatorHoverColor: c.axis, enableResize: true },
      },
      grid: { vertLines: { visible: false }, horzLines: { color: c.grid } },
      rightPriceScale: { borderColor: c.axis },
      timeScale: { borderColor: c.axis, minBarSpacing: 0.001 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: c.muted, labelBackgroundColor: c.text, style: LineStyle.Solid, width: 1 },
        horzLine: { color: c.muted, labelBackgroundColor: c.text, style: LineStyle.Dashed },
      },
    });
    chartRef.current = chart;
    const registry = new Map<ISeriesApi<SeriesType>, Registered>();
    const ind = seriesColor(mode, 0);
    const q = indicator.quarterly;
    const d = indicator.daily ?? q;
    const last = d.date[d.date.length - 1];

    const addLine = (
      data: { time: Time; value: number }[],
      meta: Registered,
      opts: Record<string, unknown> = {},
      pane = 0,
    ) => {
      const s = chart.addSeries(
        LineSeries,
        {
          color: meta.color,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
          crosshairMarkerRadius: 3,
          priceFormat: { type: "custom", formatter: meta.fmt, minMove: 0.01 },
          ...opts,
        },
        pane,
      );
      s.setData(data);
      registry.set(s, meta);
      return s;
    };

    const addGuide = (dates: string[], values: number[], title: string, style: LineStyle, alpha = 1) =>
      addLine(
        pts(dates, values),
        { name: title, color: withAlpha(c.muted, alpha), fmt: pct, inTooltip: title === "Trend", dashed: true },
        { lineWidth: 1, lineStyle: style, title, crosshairMarkerVisible: false, lastValueVisible: title === "Trend" },
      );

    // ---- Pane 0: the indicator in the chosen display --------------------------------
    if (display === "ratio") {
      if (guides === "bands") {
        addGuide(d.date, d.band_p2, "+2σ", LineStyle.Dotted, 0.8);
        addGuide(d.date, d.band_p1, "+1σ", LineStyle.Dotted);
        addGuide(d.date, d.trend, "Trend", LineStyle.Dashed);
        addGuide(d.date, d.band_m1, "−1σ", LineStyle.Dotted);
        addGuide(d.date, d.band_m2, "−2σ", LineStyle.Dotted, 0.8);
      }
      addLine(pts(q.date, q.ratio), { name: "Official (quarterly)", color: c.secondary, fmt: pct, inTooltip: true }, {
        lineVisible: false,
        pointMarkersVisible: true,
        pointMarkersRadius: 1,
        lastValueVisible: false,
        crosshairMarkerRadius: 4,
      });
      const main = addLine(pts(d.date, d.ratio), {
        name: indicator.daily ? "Buffett indicator (daily est.)" : "Buffett indicator",
        color: ind,
        fmt: pct,
        inTooltip: true,
      }, { title: "Mkt cap / GDP" });
      if (guides === "buffett") {
        for (const [v, label] of [[80, "Buffett: attractive ≤ 80%"], [200, "Buffett: “playing with fire”"]] as const) {
          main.createPriceLine({
            price: v, color: c.muted, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: label,
          });
        }
      }
      chart.priceScale("right", 0).applyOptions({
        mode: log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
        scaleMargins: { top: 0.08, bottom: 0.05 },
      });
    } else if (display === "trend") {
      const dv = DIVERGING[mode];
      const s = chart.addSeries(BaselineSeries, {
        baseValue: { type: "price", price: 0 },
        topLineColor: dv.over,
        topFillColor1: withAlpha(dv.over, 0.28),
        topFillColor2: withAlpha(dv.over, 0.04),
        bottomLineColor: dv.under,
        bottomFillColor1: withAlpha(dv.under, 0.04),
        bottomFillColor2: withAlpha(dv.under, 0.28),
        lineWidth: 2,
        priceLineVisible: false,
        title: "Vs. trend",
        priceFormat: { type: "custom", formatter: (v: number) => fmtSigned(v, 0), minMove: 0.01 },
      });
      s.setData(pts(d.date, d.deviation_pct));
      registry.set(s, { name: "Deviation from trend", color: dv.over, fmt: (v) => fmtSigned(v, 1), inTooltip: true });
      const sig = indicator.summary.trend.sigma_log;
      s.createPriceLine({ price: 0, color: c.axis, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: false, title: "" });
      if (guides !== "none") {
        for (const k of [-2, -1, 1, 2]) {
          s.createPriceLine({
            price: (Math.exp(k * sig) - 1) * 100,
            color: c.muted,
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: `${k > 0 ? "+" : "−"}${Math.abs(k)}σ`,
          });
        }
      }
    } else if (display === "indexed") {
      addLine(pts(d.date, d.ratio), { name: "Buffett indicator", color: ind, fmt: pct, inTooltip: true }, { title: "Buffett" });
      chart.priceScale("right", 0).applyOptions({
        mode: PriceScaleMode.IndexedTo100,
        scaleMargins: { top: 0.08, bottom: 0.05 },
      });
    } else {
      const s = addLine(pts(d.date, d.zscore), { name: "Buffett indicator", color: ind, fmt: sigma, inTooltip: true }, { title: "Buffett" });
      for (const k of [-2, -1, 0, 1, 2]) {
        s.createPriceLine({
          price: k,
          color: k === 0 ? c.axis : c.muted,
          lineWidth: 1,
          lineStyle: k === 0 ? LineStyle.Solid : LineStyle.Dotted,
          axisLabelVisible: k !== 0,
          title: "",
        });
      }
    }

    // ---- Overlays ----------------------------------------------------------------------
    overlays.forEach((o, i) => {
      const color = seriesColor(mode, o.slot);
      const p = o.data;
      if (paneMode) {
        const pane = i + 1;
        addLine(pts(p.date, p.value), { name: displayName(o.symbol), color, fmt: ratioFmt(o.symbol), inTooltip: true }, { title: displayName(o.symbol) }, pane);
        chart.priceScale("right", pane).applyOptions({
          mode: log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
          scaleMargins: { top: 0.1, bottom: 0.08 },
        });
      } else if (display === "indexed") {
        addLine(pts(p.date, p.value), { name: displayName(o.symbol), color, fmt: ratioFmt(o.symbol), inTooltip: true }, { title: displayName(o.symbol) });
      } else {
        addLine(pts(p.date, p.zscore), { name: displayName(o.symbol), color, fmt: sigma, inTooltip: true }, { title: displayName(o.symbol) });
      }
    });
    if (paneMode && overlays.length) {
      const panes = chart.panes();
      panes[0].setStretchFactor(2.6);
      for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(1);
    }

    // ---- Visible range: keep the user's zoom unless the range preset changed ------------
    const ts = chart.timeScale();
    if (lastRangeKey.current === range && savedRange.current) {
      try {
        ts.setVisibleRange(savedRange.current);
      } catch {
        ts.fitContent();
      }
    } else if (range === "all") {
      ts.fitContent();
    } else {
      ts.setVisibleRange({ from: shiftYears(last, RANGE_YEARS[range]) as Time, to: last as Time });
    }
    lastRangeKey.current = range;
    const onRange = () => {
      const r = ts.getVisibleRange();
      if (r) savedRange.current = { from: r.from, to: r.to };
    };
    ts.subscribeVisibleTimeRangeChange(onRange);

    // ---- Tooltip: one readout, every series at the crosshair date -----------------------
    const onMove = (param: MouseEventParams) => {
      if (!param.time || !param.point || param.point.x < 0 || param.point.y < 0) {
        setTip(null);
        return;
      }
      const rows: TooltipRow[] = [];
      for (const [s, meta] of registry) {
        if (!meta.inTooltip) continue;
        const v = param.seriesData.get(s) as { value?: number } | undefined;
        if (v?.value === undefined) continue;
        rows.push({ name: meta.name, color: meta.color, dashed: meta.dashed, text: meta.fmt(v.value) });
      }
      if (!rows.length) {
        setTip(null);
        return;
      }
      setTip({ x: param.point.x, y: param.point.y, width: el.clientWidth, date: String(param.time), rows });
    };
    chart.subscribeCrosshairMove(onMove);

    return () => {
      ts.unsubscribeVisibleTimeRangeChange(onRange);
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
    };
  }, [indicator, overlays, display, range, log, guides, mode, paneMode]);

  const legend: { name: string; color: string; dashed?: boolean }[] = [];
  const c = CHROME[mode];
  if (display === "trend") {
    legend.push({ name: "Above trend", color: DIVERGING[mode].over }, { name: "Below trend", color: DIVERGING[mode].under });
  } else {
    legend.push({ name: display === "z" ? "Buffett indicator (σ vs trend)" : "Buffett indicator", color: seriesColor(mode, 0) });
  }
  if (display === "ratio") legend.push({ name: "Official quarterly (dots)", color: c.secondary });
  if (display === "ratio" && guides === "bands") legend.push({ name: "Log trend ±1σ/±2σ", color: c.muted, dashed: true });
  for (const o of overlays) legend.push({ name: displayName(o.symbol), color: seriesColor(mode, o.slot) });

  return (
    <div>
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]" aria-label="Legend">
        {legend.map((l) => (
          <li key={l.name} className="inline-flex items-center gap-1.5">
            <LineKey color={l.color} dashed={l.dashed} />
            {l.name}
          </li>
        ))}
      </ul>
      <div className="relative" style={{ height }}>
        <div
          ref={containerRef}
          className="absolute inset-0"
          role="img"
          aria-label={`Buffett indicator chart, ${indicator.label}`}
        />
        {tip && <Tooltip tip={tip} />}
      </div>
    </div>
  );
}

function Tooltip({ tip }: { tip: TipState }) {
  // Flip to the left of the crosshair on the right half so it never overflows.
  const flip = tip.x > tip.width * 0.55;
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-40 rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-2 text-xs shadow-lg"
      style={{
        left: flip ? tip.x - 16 : tip.x + 16,
        top: Math.max(4, tip.y - 20),
        transform: flip ? "translateX(-100%)" : undefined,
      }}
    >
      <div className="mb-1 text-[var(--text-muted)]">{fmtDate(tip.date)}</div>
      {tip.rows.map((r) => (
        <div key={r.name} className="flex items-center gap-2 py-0.5 whitespace-nowrap">
          <LineKey color={r.color} dashed={r.dashed} />
          <span className="tabular font-semibold text-[var(--text-primary)]">{r.text}</span>
          <span className="text-[var(--text-secondary)]">{r.name}</span>
        </div>
      ))}
    </div>
  );
}
