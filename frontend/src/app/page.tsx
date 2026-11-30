import { Suspense } from "react";
import { Dashboard } from "@/components/Dashboard";
import { Providers } from "@/components/Providers";

export default function Home() {
  return (
    <Providers>
      {/* Dashboard reads URL search params, so it renders inside Suspense. */}
      <Suspense fallback={<div className="p-8 text-[var(--text-muted)]">Loading…</div>}>
        <Dashboard />
      </Suspense>
    </Providers>
  );
}
