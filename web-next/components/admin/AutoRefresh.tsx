// Phase 33-15 Task 2 — invisible client island that triggers
// router.refresh() on a configurable interval. Used by /admin to satisfy
// SC #2 (KPIs auto-refresh every 30s).
//
// router.refresh() re-runs the RSC tree on the server (no full page reload)
// so the KPICards pick up the latest /api/admin/kpis fetch without losing
// the ActivityFeed websocket connection (which is below this component in
// the tree but unaffected by the RSC re-render thanks to React reconciliation).

"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function AutoRefresh({ intervalMs }: { intervalMs: number }): null {
  const router = useRouter();
  useEffect(() => {
    if (intervalMs <= 0) return;
    const id = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(id);
  }, [router, intervalMs]);
  return null;
}
