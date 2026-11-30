"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import type { IndicatorResponse } from "@/lib/api";
import { fmtQuarter, fmtSigned } from "@/lib/format";
import { Card } from "./ui";

export function DataTable({ data }: { data: IndicatorResponse }) {
  const [all, setAll] = useState(false);
  const q = data.quarterly;
  const idx = q.date.map((_, i) => i).reverse();
  const rows = all ? idx : idx.slice(0, 12);

  const download = () => {
    const header = "quarter_end,market_cap_usd_b,gdp_or_gnp_usd_b_saar,ratio_pct,trend_pct,deviation_pct,zscore";
    const lines = q.date.map((d, i) =>
      [d, q.mcap_b[i], q.output_b[i], q.ratio[i], q.trend[i], q.deviation_pct[i], q.zscore[i]].join(","),
    );
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `buffett-indicator-${data.method}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Card
      title="Official quarterly readings"
      subtitle={data.label}
      actions={
        <button
          onClick={download}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1 text-xs hover:bg-[var(--wash)]"
        >
          <Download size={14} aria-hidden /> CSV
        </button>
      }
    >
      <div className="overflow-x-auto">
        <table className="tabular w-full text-right text-sm">
          <thead className="text-xs text-[var(--text-secondary)]">
            <tr className="border-b border-[var(--border)]">
              <th className="py-2 text-left font-medium">Quarter</th>
              <th className="py-2 font-medium">Market cap ($T)</th>
              <th className="hidden py-2 font-medium sm:table-cell">Output ($T)</th>
              <th className="py-2 font-medium">Ratio</th>
              <th className="hidden py-2 font-medium sm:table-cell">Trend</th>
              <th className="py-2 font-medium">Vs. trend</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={q.date[i]} className="border-b border-[var(--border)] last:border-0">
                <td className="py-1.5 text-left whitespace-nowrap">{fmtQuarter(q.date[i])}</td>
                <td>{(q.mcap_b[i] / 1000).toFixed(1)}</td>
                <td className="hidden sm:table-cell">{(q.output_b[i] / 1000).toFixed(1)}</td>
                <td className="font-medium">{q.ratio[i].toFixed(1)}%</td>
                <td className="hidden text-[var(--text-secondary)] sm:table-cell">{q.trend[i].toFixed(0)}%</td>
                <td>{fmtSigned(q.deviation_pct[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button onClick={() => setAll((v) => !v)} className="mt-3 text-xs text-[var(--accent)] hover:underline">
        {all ? "Show latest 12" : `Show all ${q.date.length} quarters`}
      </button>
    </Card>
  );
}
