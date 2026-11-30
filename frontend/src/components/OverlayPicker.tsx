"use client";

import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Loader2, Plus, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/api";
import { canHavePE, displayName, hasFriendlyName, peSymbol } from "@/lib/names";
import { MAX_OVERLAYS } from "@/lib/palette";
import type { Overlay } from "@/lib/state";
import { LineKey } from "./ui";

const PRESETS = ["^GSPC", "^IXIC", "^DJI", "SP500TR", "CAPE", "AAPL", "MSFT", "NVDA", "VTI", "QQQ", "BRK.B"];

export interface OverlayStatus {
  loading: boolean;
  error?: string;
  source?: string;
  start?: string;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function OverlayPicker({
  overlays,
  colorFor,
  status,
  onAdd,
  onRemove,
}: {
  overlays: Overlay[];
  colorFor: (slot: number) => string;
  status: Record<string, OverlayStatus>;
  onAdd: (symbol: string) => void;
  onRemove: (symbol: string) => void;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const q = useDebounced(text.trim(), 300);
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const full = overlays.length >= MAX_OVERLAYS;

  const search = useQuery({
    queryKey: ["search", q.toUpperCase()],
    queryFn: () => api.search(q),
    enabled: q.length >= 1,
    staleTime: 60 * 60_000,
  });
  const hits = search.data ?? [];

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const commit = (sym: string) => {
    if (!sym || full) return;
    onAdd(sym);
    setText("");
    setOpen(false);
    setActive(0);
  };

  const presetsLeft = PRESETS.filter((p) => !overlays.some((o) => o.symbol === p));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div ref={boxRef} className="relative w-full sm:w-72">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden
          />
          <input
            value={text}
            disabled={full}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
              setActive(0);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, Math.max(hits.length - 1, 0)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                commit(open && hits[active] ? hits[active].symbol : text.trim());
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            role="combobox"
            aria-expanded={open && hits.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            placeholder={full ? `Max ${MAX_OVERLAYS} overlays` : "Overlay a stock, ETF or index (e.g. NVDA, ^GSPC)"}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] py-1.5 pr-8 pl-8 text-sm outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
          />
          {search.isFetching && (
            <Loader2
              size={14}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 animate-spin text-[var(--text-muted)]"
              aria-hidden
            />
          )}
          {open && q && hits.length > 0 && (
            <ul
              id={listId}
              role="listbox"
              className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] py-1 shadow-lg"
            >
              {hits.map((h, i) => (
                <li
                  key={`${h.symbol}-${h.exchange}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commit(h.symbol);
                  }}
                  className={clsx(
                    "flex cursor-pointer items-baseline gap-2 px-3 py-1.5 text-sm",
                    i === active && "bg-[var(--wash)]",
                  )}
                >
                  <span className="font-medium">{h.symbol}</span>
                  <span className="truncate text-xs text-[var(--text-secondary)]">{h.name}</span>
                  <span className="ml-auto shrink-0 text-[10px] text-[var(--text-muted)]">{h.exchange}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {!full &&
          presetsLeft.slice(0, 7).map((p) => (
            <button
              key={p}
              onClick={() => commit(p)}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--border)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--wash)]"
            >
              <Plus size={12} aria-hidden />
              {displayName(p)}
            </button>
          ))}
      </div>

      {overlays.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Overlays">
          {overlays.map((o) => {
            const st = status[o.symbol];
            return (
              <li
                key={o.symbol}
                className={clsx(
                  "inline-flex items-center gap-2 rounded-full border py-1 pr-1 pl-2.5 text-xs",
                  st?.error ? "border-[var(--critical)]" : "border-[var(--border)]",
                )}
                title={st?.error}
              >
                <LineKey color={colorFor(o.slot)} />
                <span className="font-medium">{displayName(o.symbol)}</span>
                {hasFriendlyName(o.symbol) && o.symbol.startsWith("^") && (
                  <span className="text-[var(--text-muted)]">{o.symbol}</span>
                )}
                {st?.loading && <Loader2 size={12} className="animate-spin text-[var(--text-muted)]" aria-label="Loading" />}
                {st?.error && <span className="max-w-56 truncate text-[var(--critical)]">{st.error}</span>}
                {st?.start && !st.error && (
                  <span className="text-[var(--text-muted)]">
                    since {st.start.slice(0, 4)}
                    {st.source === "alpaca" ? " · Alpaca" : st.source === "shiller" ? " · Shiller, monthly" : st.source === "sec+fmp" ? " · SEC EPS" : ""}
                  </span>
                )}
                {canHavePE(o.symbol) && !overlays.some((x) => x.symbol === peSymbol(o.symbol)) && !full && (
                  <button
                    onClick={() => onAdd(peSymbol(o.symbol))}
                    title={`Add ${o.symbol}'s trailing P/E (SEC filings)`}
                    className="rounded-full border border-dashed border-[var(--border)] px-1.5 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--wash)]"
                  >
                    + P/E
                  </button>
                )}
                <button
                  onClick={() => onRemove(o.symbol)}
                  aria-label={`Remove ${o.symbol}`}
                  className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--wash)] hover:text-[var(--text-primary)]"
                >
                  <X size={14} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
