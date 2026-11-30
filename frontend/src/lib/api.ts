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

export interface BrkStatus {
  state: "idle" | "loading" | "ready" | "error" | "disabled";
  step: string;
  updated: string | null;
  error: string | null;
}

export interface BrkSummary {
  status: BrkStatus;
  balance: {
    report_date: string[];
    cash: (number | null)[];
    tbills: (number | null)[];
    cash_tbills: number[];
    assets: number[];
    cash_pct: number[];
    equities: (number | null)[];
  } | null;
  buybacks: { date: string[]; value: number[] } | null;
}

export interface BrkHolding {
  issuer: string;
  ticker: string;
  cusip: string;
  title: string;
  put_call: string;
  value: number;
  shares: number;
  weight: number;
  change: "new" | "added" | "reduced" | "unchanged" | "—";
  change_pct: number | null;
  late_disclosed: boolean;
}

export interface BrkHoldings {
  status: BrkStatus;
  periods: string[];
  period: string | null;
  prev_period?: string | null;
  total_value?: number;
  rows: BrkHolding[];
  exited: { issuer: string; ticker: string; prev_value: number; prev_shares: number }[];
  history?: { date: string[]; value: number[]; positions: number[] };
}

export interface BrkTrade {
  filing_date: string;
  issuer_name: string;
  issuer_symbol: string;
  owner: string;
  role: string;
  security: string;
  date: string;
  code: string;
  kind: string;
  shares: number;
  price: number | null;
  acq_disp: string;
  owned_after: number;
  amount: number | null;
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
  brkSummary: () => get<BrkSummary>("/api/berkshire/summary", {}),
  brkHoldings: (period?: string) =>
    get<BrkHoldings>("/api/berkshire/holdings", period ? { period } : {}),
  brkTrades: (scope: "berkshire" | "insiders") =>
    get<{ status: BrkStatus; rows: BrkTrade[] }>("/api/berkshire/trades", { scope }),
  forwardReturns: (method: Method, symbol: string, horizon: number) =>
    get<ForwardReturnsResponse>("/api/forward-returns", { method, symbol, horizon }),
};
