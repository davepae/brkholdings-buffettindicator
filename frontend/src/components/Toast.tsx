"use client";

import { CheckCircle2, Info, X } from "lucide-react";
import { useEffect } from "react";

export interface ToastMessage {
  id: number; // new id restarts the timer, even for the same text
  text: string;
  tone: "success" | "info";
  action?: { label: string; onClick: () => void };
}

/** Short message pinned to the bottom of the screen; dismisses itself after a few seconds. */
export function Toast({ toast, onClose }: { toast: ToastMessage | null; onClose: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onClose, 4000);
    return () => clearTimeout(t);
  }, [toast, onClose]);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4"
    >
      {toast && (
        <div
          key={toast.id}
          role="status"
          className="pointer-events-auto flex max-w-md items-center gap-3 rounded-full border border-[var(--border)] bg-[var(--surface-raised)] py-2 pr-2 pl-4 text-sm shadow-lg"
        >
          {toast.tone === "success" ? (
            <CheckCircle2 size={16} className="shrink-0" style={{ color: "var(--good)" }} aria-hidden />
          ) : (
            <Info size={16} className="shrink-0 text-[var(--text-secondary)]" aria-hidden />
          )}
          <span>{toast.text}</span>
          {toast.action && (
            <button
              onClick={() => {
                toast.action!.onClick();
                onClose();
              }}
              className="rounded-full px-2.5 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--wash)]"
            >
              {toast.action.label}
            </button>
          )}
          <button
            onClick={onClose}
            aria-label="Dismiss"
            className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--wash)] hover:text-[var(--text-primary)]"
          >
            <X size={14} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
