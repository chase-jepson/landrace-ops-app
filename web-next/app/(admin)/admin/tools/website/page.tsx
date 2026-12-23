// Phase 33-16 Task 2 — /admin/tools/website per-tool sub-page.
//
// Tints with the web-next surface color (amber). KPI sources are the
// website-side telemetry event types (signup, login, logout, page_view).

import type { ReactElement } from "react";
import { ToolPage } from "@/components/admin/ToolPage";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

export default async function WebsiteToolPage(): Promise<ReactElement> {
  await requireAdmin();
  return (
    <ToolPage
      tool="website"
      title="Website"
      subtitle="Last 24h"
      accent="var(--color-surface-website)"
      kpis={[
        { label: "Signups", source: "signup" },
        { label: "Logins", source: "login" },
        { label: "Logouts", source: "logout" },
        { label: "Page views", source: "page_view" }
      ]}
      emptyTitle="No website activity yet"
    />
  );
}
