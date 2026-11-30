"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Mode } from "@/lib/palette";

type ThemePref = "system" | "light" | "dark";

const ThemeContext = createContext<{
  mode: Mode;
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
}>({ mode: "light", pref: "system", setPref: () => {} });

export const useTheme = () => useContext(ThemeContext);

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

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 10 * 60_000, retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );
  const pref = useSyncExternalStore(subscribePref, readPref, () => "system" as ThemePref);
  const systemDark = useSyncExternalStore(
    subscribeSystem,
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
    () => false,
  );
  const mode: Mode = pref === "system" ? (systemDark ? "dark" : "light") : pref;

  return (
    <QueryClientProvider client={client}>
      <ThemeContext.Provider value={{ mode, pref, setPref }}>{children}</ThemeContext.Provider>
    </QueryClientProvider>
  );
}
