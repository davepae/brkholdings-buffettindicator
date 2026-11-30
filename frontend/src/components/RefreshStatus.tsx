"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return `${h} hour${h === 1 ? "" : "s"} ago`;
}

export function RefreshStatus() {
  const q = useQuery({ queryKey: ["health"], queryFn: api.health, refetchInterval: 5 * 60_000 });
  const r = q.data?.refresh;
  if (!r) return null;
  return (
    <footer className="pb-4 text-center text-xs text-[var(--text-muted)]">
      {r.last_ok ? `Data refreshed ${ago(r.last_ok)}` : r.last_run ? "Refreshing data…" : "Refresh pending"}
      {r.next_run && ` · next refresh ${new Date(r.next_run).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
      {r.errors.length > 0 && <span className="text-[var(--critical)]"> · {r.errors.length} source(s) failed: {r.errors.join(", ")}</span>}
    </footer>
  );
}
