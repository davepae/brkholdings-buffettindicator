export type Method = "z1_gdp" | "z1_gnp";

type Cols<K extends string> = { date: string[] } & Record<K, number[]>;
type TrendCols = "trend" | "band_m2" | "band_m1" | "band_p1" | "band_p2" | "deviation_pct" | "zscore";

export interface IndicatorResponse {
  method: Method;
  label: string;
  summary: {
    official: { date: string; ratio: number };
    estimate: {
      date: string;
      ratio: number;
      anchor_date: string;
      output_extrapolated: boolean;
      proxy: string;
    } | null;
    percentile: number;
    deviation_pct: number;
    zscore: number;
    trend: { drift_pct_per_year: number; sigma_log: number };
    history_start: string;
    all_time_high: { date: string; ratio: number };
  };
  quarterly: Cols<"ratio" | "mcap_b" | "output_b" | TrendCols>;
  daily: Cols<"ratio" | TrendCols> | null;
}

export interface PriceResponse {
  symbol: string;
  source: "fmp" | "alpaca";
  start: string;
  end: string;
  date: string[];
  value: number[];
  zscore: number[];
}

export interface SearchHit {
  symbol: string;
  name: string;
  exchange: string;
}

export interface Fit {
  slope: number;
  intercept: number;
  r2: number;
  resid_sd: number;
  implied_now: number;
}

export interface ForwardReturnsResponse {
  symbol: string;
  source: string;
  horizon_years: number;
  points: { date: string[]; ratio: number[]; deviation_pct: number[]; ann_return: number[] };
  fits: { log_ratio: Fit; deviation: Fit } | null;
}

export interface GlobalResponse {
  indicator: string;
  latest: { iso3: string; name: string; region: string; year: number; value: number }[];
  series: Record<string, { year: number[]; value: number[] }>;
}

export interface HealthResponse {
  ok: boolean;
  refresh: { last_run: string | null; last_ok: string | null; errors: string[]; next_run: string | null };
}

export class ApiError extends Error {}

async function get<T>(path: string, params: Record<string, string | number>): Promise<T> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const res = await fetch(qs.size ? `${path}?${qs}` : path);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") detail = body.detail;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  indicator: (method: Method) => get<IndicatorResponse>("/api/indicator", { method }),
  prices: (symbol: string) => get<PriceResponse>("/api/prices", { symbol }),
  search: (q: string) => get<SearchHit[]>("/api/search", { q }),
  global: () => get<GlobalResponse>("/api/global", {}),
  health: () => get<HealthResponse>("/api/health", {}),
  forwardReturns: (method: Method, symbol: string, horizon: number) =>
    get<ForwardReturnsResponse>("/api/forward-returns", { method, symbol, horizon }),
};
