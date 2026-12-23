// Phase 33-16 Task 2 — /admin/tools/compare per-tool sub-page.
//
// Renders 4 KPI cards tinted by the comparison-tool surface color (purple)
// plus a recent-activity AdminTable. KPI sources are event_type counters
// from the FastAPI /api/admin/tools handler (last 24h).

import type { ReactElement } from "react";
import { ToolPage } from "@/components/admin/ToolPage";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

export default async function CompareToolPage(): Promise<ReactElement> {
  await requireAdmin();
  return (
    <ToolPage
      tool="compare"
      title="Comparison Tool"
      subtitle="Last 24h"
      accent="var(--color-surface-compare)"
      kpis={[
        { label: "Total events (24h)", source: "__total__" },
        { label: "Runs started", source: "run_started" },
        { label: "Runs completed", source: "run_completed" },
        { label: "Paid unlocks", source: "paid_unlock" }
      ]}
      emptyTitle="No compare-tool activity yet"
    />
  );
}
