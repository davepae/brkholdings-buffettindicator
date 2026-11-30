const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-06-30" -> "Jun 30, 2026" (no timezone shifting). */
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** "2026-06-30" -> "Q2 2026" */
export function fmtQuarter(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return `Q${Math.ceil(m / 3)} ${y}`;
}

export function fmtPct(v: number, digits = 1): string {
  return `${v.toFixed(digits)}%`;
}

export function fmtSigned(v: number, digits = 0, suffix = "%"): string {
  const s = v.toFixed(digits);
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${s.replace("-", "")}${suffix}`;
}

export function ordinal(n: number): string {
  // Keep a decimal near the extremes so 99.7 doesn't read as "100th".
  if (n > 99 && n < 100) return `${n.toFixed(1)}th`;
  const r = Math.round(n);
  const s = ["th", "st", "nd", "rd"];
  const v = r % 100;
  return `${r}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

export type Zone = { label: string; tone: "good" | "neutral" | "warning" | "serious" | "critical" };

/** Valuation zone from the z-score vs. long-run log trend. */
export function zoneFor(z: number): Zone {
  if (z >= 2) return { label: "Extremely overvalued", tone: "critical" };
  if (z >= 1) return { label: "Overvalued", tone: "critical" };
  if (z >= 0.5) return { label: "Modestly overvalued", tone: "serious" };
  if (z > -0.5) return { label: "Fairly valued", tone: "neutral" };
  if (z > -1) return { label: "Modestly undervalued", tone: "good" };
  return { label: "Undervalued", tone: "good" };
}
