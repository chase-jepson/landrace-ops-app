// Phase 33-16 Task 3 — /admin/users/[id] full 360 view (SC #5).
//
// Header (email + role + signup date) → 4 KPI cards (runs, lessons,
// total spend) → unified event timeline (last 50 events).
//
// The timeline is the single most useful screen for incident triage: one
// scroll surface showing everything the user did across surfaces in
// chronological order. We render with AdminTable for visual consistency
// with /admin/users.
//
// 404 handling: getUserTimeline throws on non-2xx; we detect the 404 case
// from the message string and call next/navigation's notFound() so the
// admin shell shows its own not-found UI rather than a 500 (T-32-16-02).

import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import { getUserTimeline, type UserTimeline } from "@/lib/admin/client";
import { AdminTable, type Column } from "@/components/admin/AdminTable";
import { KPICard } from "@/components/admin/KPICard";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

type Evt = UserTimeline["events"][number];

const EVENT_COLUMNS: Column<Evt>[] = [
  {
    header: "Time",
    render: (e) => (
      <span className="font-mono text-xs text-text-secondary">
        {new Date(e.occurred_at).toISOString().slice(0, 19)}Z
      </span>
    )
  },
  {
    header: "Event",
    render: (e) => <span className="font-semibold">{e.event_type}</span>
  },
  {
    header: "Props",
    render: (e) => (
      <span className="block max-w-md truncate font-mono text-xs text-text-muted">
        {JSON.stringify(e.properties)}
      </span>
    )
  }
];

export default async function UserDetailPage({
  params
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement> {
  await requireAdmin();
  const { id } = await params;
  let tl: UserTimeline;
  try {
    tl = await getUserTimeline(id);
  } catch (e) {
    if (String(e).includes("404")) notFound();
    throw e;
  }

  const totalSpend = tl.profile.total_spend_cents;

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          {tl.profile.email || "(no email)"}
        </h1>
        <p className="mt-1 font-mono text-sm text-text-secondary">
          {tl.profile.display_name ?? "(no display name)"}
          {tl.profile.role ? ` , ${tl.profile.role}` : ""}
          {tl.profile.signup_at
            ? ` , joined ${tl.profile.signup_at.slice(0, 10)}`
            : ""}
        </p>
      </header>

      <section className="grid grid-cols-3 gap-6">
        <KPICard label="Runs" value={tl.runs.length} />
        <KPICard
          label="Lessons"
          value={tl.lessons.length}
          accent="var(--color-surface-training)"
        />
        <KPICard
          label="Total Spend"
          value={`$${(totalSpend / 100).toFixed(2)}`}
          accent="var(--color-surface-website)"
        />
      </section>

      <section>
        <h2 className="mb-4 text-base font-semibold text-text-primary">
          Last 50 events
        </h2>
        <AdminTable
          columns={EVENT_COLUMNS}
          rows={tl.events}
          keyOf={(e) => e.id}
          emptyTitle="No events yet"
          emptyHint="Events appear here as the user interacts with any surface."
        />
      </section>
    </div>
  );
}
