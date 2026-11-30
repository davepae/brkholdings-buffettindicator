"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import type { Mode } from "@/lib/palette";

type ThemePref = "system" | "light" | "dark";

const THEME_EVENT = "themepref";

function readPref(): ThemePref {
  try {
    const t = localStorage.getItem("theme");
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

function subscribePref(cb: () => void) {
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function subscribeSystem(cb: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function setPref(p: ThemePref) {
  try {
    if (p === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", p);
  } catch {
    /* storage unavailable: theme still applies for this page view */
  }
  if (p === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = p;
  window.dispatchEvent(new Event(THEME_EVENT));
}

/**
 * Theme preference and resolved mode.
 *
 * Deliberately a hook (not context): useSyncExternalStore returns the server snapshot
 * while *the calling component* hydrates, then re-renders with the browser value. A
 * context value would already be the browser value by the time components inside a
 * Suspense boundary hydrate, which causes hydration mismatches.
 */
export function useTheme(): { mode: Mode; pref: ThemePref; setPref: (p: ThemePref) => void } {
  const pref = useSyncExternalStore(subscribePref, readPref, () => "system" as ThemePref);
  const systemDark = useSyncExternalStore(
    subscribeSystem,
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
    () => false,
  );
  const mode: Mode = pref === "system" ? (systemDark ? "dark" : "light") : pref;
  return { mode, pref, setPref };
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 10 * 60_000, retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
