import type { IndicatorResponse } from "@/lib/api";
import { fmtQuarter } from "@/lib/format";
import { displayName } from "@/lib/names";
import { Card } from "./ui";

export function Methodology({ data }: { data: IndicatorResponse }) {
  const s = data.summary;
  return (
    <Card title="How this is calculated">
      <div className="grid gap-6 text-sm leading-relaxed text-[var(--text-secondary)] md:grid-cols-2">
        <div className="space-y-3">
          <p>
            <b className="text-[var(--text-primary)]">Ratio.</b> Market value of US corporate equities (Fed Z.1,
            FRED <code>NCBEILQ027S</code>) divided by nominal {data.method === "z1_gnp" ? "GNP" : "GDP"} (FRED,
            seasonally adjusted annual rate). This is close to Buffett&apos;s original 2001 construction.
          </p>
          <p>
            <b className="text-[var(--text-primary)]">Daily estimate.</b> The last official quarter (
            {fmtQuarter(s.official.date)}) is carried forward with the {displayName(s.estimate?.proxy ?? "^GSPC")}&apos;s move
            since then. {s.estimate?.output_extrapolated
              ? "GDP beyond the latest release is extrapolated at its trailing four-quarter growth rate."
              : "GDP is interpolated between releases."}{" "}
            It resets to the official figure when the Fed publishes each Z.1 release.
          </p>
          <p>
            <b className="text-[var(--text-primary)]">Trend &amp; bands.</b> A log-linear trend fitted to all quarters.
            The ratio has drifted up about {s.trend.drift_pct_per_year.toFixed(1)}% a year, so fixed thresholds
            become misleading over time. Bands are ±1σ and ±2σ of the log residuals.
          </p>
        </div>
        <div className="space-y-3">
          <p>
            <b className="text-[var(--text-primary)]">Caveats.</b> GDP is domestic, but US companies earn a large
            share of profits abroad, which inflates the ratio. Structurally higher margins (e.g. tech concentration)
            may explain part of the drift. The ratio ignores corporate debt and interest rates.
          </p>
          <p>
            <b className="text-[var(--text-primary)]">Overlays.</b> Prices from Financial Modeling Prep; symbols the
            FMP free plan refuses (e.g. VTI, QQQ) come from Alpaca, which starts in 2016. Indexed mode rebases every
            series to 100 at the left edge of the visible range; σ mode shows each series&apos; distance from its own
            log-linear trend.
          </p>
          <p>
            <b className="text-[var(--text-primary)]">Total return &amp; CAPE.</b> The S&amp;P 500 total-return, real
            total-return and CAPE series are built from Robert Shiller&apos;s monthly data (since 1871), reinvesting
            dividends monthly and deflating by CPI. Data refreshes automatically every 6 hours while the app runs.
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Not investment advice. See the{" "}
            <a className="text-[var(--accent)] hover:underline" href="https://en.wikipedia.org/wiki/Buffett_indicator" target="_blank" rel="noreferrer">
              Wikipedia article
            </a>{" "}
            for background.
          </p>
        </div>
      </div>
    </Card>
  );
}
