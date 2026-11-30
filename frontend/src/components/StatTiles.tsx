"use client";

import { AlertTriangle, CheckCircle2, CircleDot, TrendingDown, TrendingUp } from "lucide-react";
import type { ForwardReturnsResponse, IndicatorResponse } from "@/lib/api";
import { displayName } from "@/lib/names";
import { fmtDate, fmtPct, fmtQuarter, fmtSigned, ordinal, zoneFor } from "@/lib/format";

const TONE_COLOR = {
  good: "var(--good)",
  neutral: "var(--text-secondary)",
  warning: "var(--warning)",
  serious: "var(--serious)",
  critical: "var(--critical)",
} as const;

function Tile({ label, value, foot }: { label: string; value: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <div className="card flex min-w-0 flex-col gap-1 p-4">
      <div className="text-xs text-[var(--text-secondary)]">{label}</div>
      <div className="text-2xl font-semibold tracking-tight">{value}</div>
      {foot && <div className="text-xs text-[var(--text-muted)]">{foot}</div>}
    </div>
  );
}

export function StatTiles({
  data,
  fwd,
}: {
  data: IndicatorResponse;
  fwd: ForwardReturnsResponse | undefined;
}) {
  const s = data.summary;
  const headline = s.estimate ?? { date: s.official.date, ratio: s.official.ratio };
  const zone = zoneFor(s.zscore);
  const ZoneIcon = zone.tone === "good" ? CheckCircle2 : zone.tone === "neutral" ? CircleDot : AlertTriangle;
  const fit = fwd?.fits?.deviation;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
      <div className="card col-span-2 flex flex-col gap-2 p-4 lg:col-span-1">
        <div className="text-xs text-[var(--text-secondary)]">
          {s.estimate ? `Daily estimate · ${fmtDate(headline.date)}` : `Official · ${fmtQuarter(headline.date)}`}
        </div>
        <div className="text-5xl font-semibold tracking-tight">{fmtPct(headline.ratio, 0)}</div>
        <div className="flex items-center gap-1.5 text-sm font-medium" style={{ color: TONE_COLOR[zone.tone] }}>
          <ZoneIcon size={16} strokeWidth={2.5} aria-hidden />
          <span>{zone.label}</span>
        </div>
      </div>
      <Tile
        label={`Official · ${fmtQuarter(s.official.date)}`}
        value={fmtPct(s.official.ratio, 1)}
        foot="Fed Z.1 release (lags ~10 weeks)"
      />
      <Tile
        label="Historical percentile"
        value={ordinal(s.percentile)}
        foot={`of quarters since ${s.history_start.slice(0, 4)}`}
      />
      <Tile
        label="Vs. long-run trend"
        value={
          <span className="inline-flex items-center gap-1.5">
            {s.deviation_pct >= 0 ? (
              <TrendingUp size={20} aria-hidden />
            ) : (
              <TrendingDown size={20} aria-hidden />
            )}
            {fmtSigned(s.deviation_pct)}
          </span>
        }
        foot={`${fmtSigned(s.zscore, 1, "σ")} · trend drifts ${fmtSigned(s.trend.drift_pct_per_year, 1)}/yr`}
      />
      <Tile
        label={`Implied ${fwd?.horizon_years ?? 10}-yr ${displayName(fwd?.symbol ?? "SP500TR")}`}
        value={fit ? `${fmtSigned(fit.implied_now, 1)}/yr` : "—"}
        foot={fit ? `±${fit.resid_sd.toFixed(1)}pp typical miss · R² ${fit.r2.toFixed(2)}` : "fitting…"}
      />
    </div>
  );
}
