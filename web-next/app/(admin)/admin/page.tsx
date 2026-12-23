// Phase 33-15 Task 2 — /admin overview landing.
//
// Renders 8 KPI cards (top), a Realtime-subscribed activity feed (middle),
// and 4 per-tool mini-cards (bottom). Auto-refreshes every 30s via the
// AutoRefresh client island.
//
// Field mapping: the FastAPI router (api/routers/admin.py::get_kpis) returns
// the 8 columns from api/schemas/admin.py::KPIResponse. We compute one
// derived metric (error rate = errors_24h / today_events) here at the page
// boundary; everything else flows through 1:1.
//
// Sparklines: the API does NOT yet emit hourly buckets per metric (that's a
// later phase deliverable). Each card receives an empty array so the
// Sparkline reserves layout space without rendering a chart.
//
// Pre-conditions: this RSC runs INSIDE the (admin) layout, which calls
// requireAdmin() before children render. Any error here surfaces as a 500
// inside the admin shell — non-admins never see this page (404 from the
// layout's notFound()).

import type { ReactElement } from "react";
import { getAdminKpis } from "@/lib/admin/client";
import { KPICard } from "@/components/admin/KPICard";
import { ToolMiniCard } from "@/components/admin/ToolMiniCard";
import { ActivityFeed } from "@/components/admin/ActivityFeed";
import { AutoRefresh } from "@/components/admin/AutoRefresh";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fmtCents(n: number): string {
  return `$${(n / 100).toFixed(2)}`;
}

function errorRate(errors24h: number, todayEvents: number): string {
  if (todayEvents <= 0) return "0.00%";
  return `${((errors24h / todayEvents) * 100).toFixed(2)}%`;
}

type KpisOrError =
  | { ok: true; data: Awaited<ReturnType<typeof getAdminKpis>> }
  | { ok: false; message: string };

async function loadKpis(): Promise<KpisOrError> {
  try {
    return { ok: true, data: await getAdminKpis() };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export default async function AdminOverviewPage(): Promise<ReactElement> {
  await requireAdmin();
  const result = await loadKpis();

  if (!result.ok) {
    return (
      <div className="flex flex-col gap-6">
        <header>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
            Admin
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Platform-ops overview
          </p>
        </header>
        <div className="rounded-lg border border-red-900/50 bg-red-950/30 p-6">
          <h2 className="text-lg font-semibold text-red-200">KPI fetch failed</h2>
          <p className="mt-2 text-sm text-red-100/80">
            {result.message}
          </p>
          <p className="mt-4 text-xs text-red-100/60">
            Check FastAPI logs on Railway. The shell still works, so other admin
            pages may load. Refresh after the API recovers.
          </p>
        </div>
      </div>
    );
  }

  const kpis = result.data;
  const sparklines = kpis.sparklines ?? {};

  return (
    <div className="flex flex-col gap-12">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          Admin
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Platform-ops overview, auto-refreshes every 30s
        </p>
      </header>

      {/* Auto-refresh the RSC tree every 30s so KPIs pick up the latest rollup. */}
      <AutoRefresh intervalMs={30000} />

      {/* KPI grid — 2 cols on mobile, 4 on lg+. The 4-col layout was
          overflowing $-amounts and percentages on iPhone-width viewports
          (35-punchlist mobile fix). */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
        <KPICard
          label="DAU"
          value={kpis.active_users_24h.toLocaleString()}
          spark={sparklines.dau ?? []}
        />
        <KPICard
          label="Signups Today"
          value={kpis.signups_today}
          spark={sparklines.signups_today ?? []}
        />
        <KPICard
          label="Events Today"
          value={kpis.today_events.toLocaleString()}
          spark={sparklines.today_events ?? []}
        />
        <KPICard
          label="Revenue Today"
          value={fmtCents(kpis.revenue_today_cents)}
          spark={sparklines.revenue_today_cents ?? []}
          accent="#f59e0b"
        />
        <KPICard
          label="Comparison Runs"
          value={kpis.runs_today}
          spark={sparklines.runs_today ?? []}
          accent="#8b5cf6"
        />
        <KPICard
          label="Lessons Completed"
          value={kpis.lessons_today}
          spark={sparklines.lessons_today ?? []}
          accent="#10b981"
        />
        <KPICard
          label="Error Rate"
          value={errorRate(kpis.errors_24h, kpis.today_events)}
          spark={sparklines.error_rate ?? []}
          accent="#ef4444"
        />
      </section>

      {/* Activity feed — Realtime broadcast on admin_activity_feed. */}
      <section>
        <ActivityFeed initial={[]} />
      </section>

      {/* Tool mini-cards — entry points to per-tool admin views. */}
      <section>
        <h2 className="mb-4 text-base font-semibold text-text-primary">Tools</h2>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
          <ToolMiniCard
            label="Website"
            href="/admin/tools/website"
            tint="var(--color-surface-website)"
            kpis={[
              { label: "DAU", value: kpis.active_users_24h },
              { label: "Signups", value: kpis.signups_today }
            ]}
          />
          <ToolMiniCard
            label="Training"
            href="/admin/tools/training"
            tint="var(--color-surface-training)"
            kpis={[
              { label: "Lessons", value: kpis.lessons_today },
              { label: "Events", value: kpis.today_events }
            ]}
          />
          <ToolMiniCard
            label="Compare"
            href="/admin/tools/compare"
            tint="var(--color-surface-compare)"
            kpis={[
              { label: "Runs", value: kpis.runs_today },
              { label: "Revenue", value: fmtCents(kpis.revenue_today_cents) }
            ]}
          />
        </div>
      </section>
    </div>
  );
}
