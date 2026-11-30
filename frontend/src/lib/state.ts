"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import type { Method } from "./api";
import { MAX_OVERLAYS } from "./palette";

export type Display = "ratio" | "trend" | "indexed" | "z";
export type Range = "5y" | "10y" | "25y" | "50y" | "all";
export type Guides = "bands" | "buffett" | "none";

export interface Overlay {
  symbol: string;
  slot: number; // categorical color slot (1..7); stays with the symbol
}

export interface ViewState {
  method: Method;
  display: Display;
  range: Range;
  log: boolean;
  guides: Guides;
  overlays: Overlay[];
  horizon: 5 | 10;
  fwdSymbol: string;
  fwdX: "deviation" | "ratio";
  countries: Overlay[]; // world comparison selection (iso3 + stable color slot)
}

const DEFAULTS: ViewState = {
  method: "z1_gdp",
  display: "ratio",
  range: "all",
  log: true,
  guides: "bands",
  overlays: [],
  horizon: 10,
  fwdSymbol: "SP500TR",
  fwdX: "deviation",
  countries: [
    { symbol: "USA", slot: 0 },
    { symbol: "JPN", slot: 1 },
    { symbol: "GBR", slot: 2 },
    { symbol: "CHN", slot: 3 },
    { symbol: "IND", slot: 4 },
  ],
};
export const MAX_COUNTRIES = 6;

function parseCountries(raw: string | null): Overlay[] {
  if (raw === null) return DEFAULTS.countries;
  const out: Overlay[] = [];
  for (const part of raw.split(",")) {
    const [iso, slotStr] = part.split(":");
    const slot = Number(slotStr);
    if (!/^[A-Z]{3}$/.test(iso ?? "") || out.some((o) => o.symbol === iso)) continue;
    if (!(slot >= 0 && slot < 8) || out.some((o) => o.slot === slot)) continue;
    out.push({ symbol: iso, slot });
  }
  return out.slice(0, MAX_COUNTRIES);
}

function pick<T extends string>(v: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

function parseOverlays(raw: string | null): Overlay[] {
  if (!raw) return [];
  const out: Overlay[] = [];
  for (const part of raw.split(",")) {
    const [sym, slotStr] = part.split(":");
    const slot = Number(slotStr);
    if (!sym || out.some((o) => o.symbol === sym.toUpperCase())) continue;
    if (!(slot >= 1 && slot <= MAX_OVERLAYS) || out.some((o) => o.slot === slot)) continue;
    out.push({ symbol: sym.toUpperCase(), slot });
  }
  return out.slice(0, MAX_OVERLAYS);
}

export function useViewState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const state: ViewState = useMemo(
    () => ({
      method: pick(params.get("m"), ["z1_gdp", "z1_gnp"] as const, DEFAULTS.method),
      display: pick(params.get("v"), ["ratio", "trend", "indexed", "z"] as const, DEFAULTS.display),
      range: pick(params.get("r"), ["5y", "10y", "25y", "50y", "all"] as const, DEFAULTS.range),
      log: params.get("log") ? params.get("log") === "1" : DEFAULTS.log,
      guides: pick(params.get("g"), ["bands", "buffett", "none"] as const, DEFAULTS.guides),
      overlays: parseOverlays(params.get("o")),
      horizon: params.get("h") === "5" ? 5 : 10,
      fwdSymbol: params.get("fs")?.toUpperCase() || DEFAULTS.fwdSymbol,
      fwdX: pick(params.get("fx"), ["deviation", "ratio"] as const, DEFAULTS.fwdX),
      countries: parseCountries(params.get("gc")),
    }),
    [params],
  );

  const update = useCallback(
    (patch: Partial<ViewState>) => {
      const next = { ...state, ...patch };
      const q = new URLSearchParams();
      if (next.method !== DEFAULTS.method) q.set("m", next.method);
      if (next.display !== DEFAULTS.display) q.set("v", next.display);
      if (next.range !== DEFAULTS.range) q.set("r", next.range);
      if (next.log !== DEFAULTS.log) q.set("log", next.log ? "1" : "0");
      if (next.guides !== DEFAULTS.guides) q.set("g", next.guides);
      if (next.overlays.length) q.set("o", next.overlays.map((o) => `${o.symbol}:${o.slot}`).join(","));
      if (next.horizon !== DEFAULTS.horizon) q.set("h", String(next.horizon));
      if (next.fwdSymbol !== DEFAULTS.fwdSymbol) q.set("fs", next.fwdSymbol);
      if (next.fwdX !== DEFAULTS.fwdX) q.set("fx", next.fwdX);
      const gc = next.countries.map((o) => `${o.symbol}:${o.slot}`).join(",");
      if (gc !== DEFAULTS.countries.map((o) => `${o.symbol}:${o.slot}`).join(",")) q.set("gc", gc);
      const qs = q.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [state, router, pathname],
  );

  const addOverlay = useCallback(
    (symbol: string) => {
      const sym = symbol.trim().toUpperCase();
      if (!sym || state.overlays.some((o) => o.symbol === sym)) return;
      if (state.overlays.length >= MAX_OVERLAYS) return;
      const used = new Set(state.overlays.map((o) => o.slot));
      let slot = 1;
      while (used.has(slot)) slot++;
      update({ overlays: [...state.overlays, { symbol: sym, slot }] });
    },
    [state.overlays, update],
  );

  const removeOverlay = useCallback(
    (symbol: string) => {
      const overlays = state.overlays.filter((o) => o.symbol !== symbol);
      const patch: Partial<ViewState> = { overlays };
      if (state.fwdSymbol === symbol) patch.fwdSymbol = DEFAULTS.fwdSymbol;
      update(patch);
    },
    [state.overlays, state.fwdSymbol, update],
  );

  const toggleCountry = useCallback(
    (iso: string) => {
      if (state.countries.some((c) => c.symbol === iso)) {
        update({ countries: state.countries.filter((c) => c.symbol !== iso) });
        return;
      }
      if (state.countries.length >= MAX_COUNTRIES) return;
      const used = new Set(state.countries.map((c) => c.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      update({ countries: [...state.countries, { symbol: iso, slot }] });
    },
    [state.countries, update],
  );

  return { state, update, addOverlay, removeOverlay, toggleCountry };
}
