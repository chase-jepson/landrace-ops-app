// Phase 33-16 Task 2 — /admin/tools/training per-tool sub-page.
//
// Tints with the training surface color (mint, aliases the brand mint).
// KPI sources are training-platform event types from Phase 30.

import type { ReactElement } from "react";
import { ToolPage } from "@/components/admin/ToolPage";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

export default async function TrainingToolPage(): Promise<ReactElement> {
  await requireAdmin();
  return (
    <ToolPage
      tool="training"
      title="Operations Academy"
      subtitle="Last 24h"
      accent="var(--color-surface-training)"
      kpis={[
        { label: "Total events (24h)", source: "__total__" },
        { label: "Lessons completed", source: "lesson_completed" },
        { label: "Quizzes passed", source: "quiz_passed" },
        { label: "Certificates issued", source: "certificate_issued" }
      ]}
      emptyTitle="No training activity yet"
    />
  );
}
