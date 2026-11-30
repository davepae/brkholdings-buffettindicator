"use client";

import { useQuery } from "@tanstack/react-query";
import type { EChartsCoreOption } from "echarts/core";
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { CHROME, type Mode, seriesColor, withAlpha } from "@/lib/palette";
import { MAX_COUNTRIES, type Overlay } from "@/lib/state";
import { EChart } from "./EChart";
import { Card, LineKey, Segmented } from "./ui";

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
// Largest economies by GDP (World Bank has no Taiwan series).
const MAJOR = [
  "USA", "CHN", "JPN", "DEU", "IND", "GBR", "FRA", "ITA", "CAN", "BRA", "KOR", "AUS",
  "ESP", "MEX", "IDN", "NLD", "SAU", "CHE", "SWE", "ZAF", "TUR", "POL",
];

export function GlobalComparison({
  selected,
  onToggle,
  mode,
}: {
  selected: Overlay[];
  onToggle: (iso3: string) => void;
  mode: Mode;
}) {
  const [scope, setScope] = useState<"major" | "all">("major");
  const q = useQuery({ queryKey: ["global"], queryFn: api.global, staleTime: 6 * 3600_000 });
  const c = CHROME[mode];
  const slotOf = useMemo(() => new Map(selected.map((s) => [s.symbol, s.slot])), [selected]);
  const nameOf = useMemo(
    () => new Map((q.data?.latest ?? []).map((r) => [r.iso3, r.name.replace(", China", "")])),
    [q.data],
  );

  const bars = useMemo(() => {
    if (!q.data) return [];
    const rows = q.data.latest.filter((r) => scope === "all" || MAJOR.includes(r.iso3));
    return [...rows].sort((a, b) => a.value - b.value); // ascending: largest ends on top
  }, [q.data, scope]);
  const newest = Math.max(0, ...bars.map((b) => b.year));

  const barOption = useMemo<EChartsCoreOption>(() => ({
    animation: false,
    grid: { left: 8, right: 48, top: 4, bottom: 4, containLabel: true },
    tooltip: {
      trigger: "item",
      backgroundColor: mode === "dark" ? "#222220" : "#ffffff",
      borderColor: mode === "dark" ? "rgba(255,255,255,0.1)" : "rgba(11,11,11,0.1)",
      textStyle: { color: c.text, fontFamily: FONT, fontSize: 12 },
      formatter: (p: { dataIndex: number }) => {
        const r = bars[p.dataIndex];
        return `<b>${r.value.toFixed(0)}%</b> of GDP<br/><span style="color:${c.secondary}">${r.name} · ${r.year}</span><br/><span style="color:${c.muted}">Click to ${slotOf.has(r.iso3) ? "remove from" : "add to"} the history chart</span>`;
      },
    },
    xAxis: { type: "value", show: false },
    yAxis: {
      type: "category",
      data: bars.map((r) => `${nameOf.get(r.iso3) ?? r.name}${r.year < newest - 1 ? ` ('${String(r.year).slice(2)})` : ""}`),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: c.secondary, fontFamily: FONT, fontSize: 11 },
    },
    series: [{
      type: "bar",
      barCategoryGap: 3,
      cursor: "pointer",
      data: bars.map((r) => ({
        value: r.value,
        itemStyle: {
          color: slotOf.has(r.iso3) ? seriesColor(mode, slotOf.get(r.iso3)!) : withAlpha(c.muted, 0.35),
          borderRadius: [0, 4, 4, 0],
        },
      })),
      label: {
        show: true,
        position: "right",
        color: c.secondary,
        fontFamily: FONT,
        fontSize: 11,
        formatter: (p: { value: number }) => `${p.value.toFixed(0)}%`,
      },
    }],
  }), [bars, slotOf, nameOf, newest, mode, c]);

  const lineOption = useMemo<EChartsCoreOption | null>(() => {
    if (!q.data) return null;
    return {
      animation: false,
      grid: { left: 44, right: 16, top: 12, bottom: 28 },
      tooltip: {
        trigger: "axis",
        backgroundColor: mode === "dark" ? "#222220" : "#ffffff",
        borderColor: mode === "dark" ? "rgba(255,255,255,0.1)" : "rgba(11,11,11,0.1)",
        textStyle: { color: c.text, fontFamily: FONT, fontSize: 12 },
        axisPointer: { type: "line", lineStyle: { color: c.muted } },
        valueFormatter: (v: number) => (v == null ? "—" : `${v.toFixed(0)}%`),
      },
      xAxis: {
        type: "value",
        min: "dataMin",
        max: "dataMax",
        axisLine: { lineStyle: { color: c.axis } },
        axisTick: { show: false },
        axisLabel: { color: c.muted, fontFamily: FONT, fontSize: 11, formatter: (v: number) => String(v) },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: c.muted, fontFamily: FONT, fontSize: 11, formatter: "{value}%" },
        splitLine: { lineStyle: { color: c.grid } },
      },
      series: selected
        .filter((s) => q.data!.series[s.symbol])
        .map((s) => {
          const d = q.data!.series[s.symbol];
          return {
            name: nameOf.get(s.symbol) ?? s.symbol,
            type: "line",
            showSymbol: false,
            lineStyle: { width: 2, color: seriesColor(mode, s.slot) },
            itemStyle: { color: seriesColor(mode, s.slot) },
            data: d.year.map((y, i) => [y, d.value[i]]),
          };
        }),
    };
  }, [q.data, selected, nameOf, mode, c]);

  return (
    <Card
      title="Around the world"
      subtitle="Market cap of listed domestic companies as % of GDP (World Bank, annual). A different measure from the Fed-based US figure above, and cross-country levels aren't directly comparable."
      actions={
        <Segmented
          label="Countries"
          value={scope}
          onChange={setScope}
          options={[
            { value: "major", label: "Major economies" },
            { value: "all", label: `All (${q.data?.latest.length ?? "…"})` },
          ]}
        />
      }
    >
      {q.isError && <p className="text-sm text-[var(--critical)]">{q.error.message}</p>}
      {q.data && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div>
            <p className="mb-2 text-xs text-[var(--text-muted)]">
              Latest year available · click a bar to compare its history (up to {MAX_COUNTRIES})
            </p>
            <div className="max-h-[520px] overflow-y-auto pr-1">
              <EChart
                option={barOption}
                height={Math.max(240, bars.length * 20)}
                ariaLabel="Market cap to GDP by country, latest year"
                onClick={(i) => onToggle(bars[i].iso3)}
              />
            </div>
          </div>
          <div>
            <ul className="mb-2 flex flex-wrap gap-2" aria-label="Countries in history chart">
              {selected.map((s) => (
                <li
                  key={s.symbol}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] py-0.5 pr-1 pl-2 text-xs"
                >
                  <LineKey color={seriesColor(mode, s.slot)} />
                  {nameOf.get(s.symbol) ?? s.symbol}
                  <button
                    onClick={() => onToggle(s.symbol)}
                    aria-label={`Remove ${nameOf.get(s.symbol) ?? s.symbol}`}
                    className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--wash)]"
                  >
                    <X size={12} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            {lineOption && (
              <EChart option={lineOption} height={420} ariaLabel="Market cap to GDP history for selected countries" />
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
