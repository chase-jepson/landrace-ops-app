// Phase 33-17 Task 3b — /admin/alerts/[id] firing history (SC #13).
//
// RSC. Reads recent audit rows tagged with this condition_key via
// getAlertHistory(), rendered as a compact table. Each row's
// after_snapshot is summarised inline; clicking would open a drawer in a
// follow-up plan that adds GET /api/admin/audit/{id}.

import type { ReactElement } from "react";
import { getAlertHistory, type AlertHistoryRow } from "@/lib/admin/client";
import { AdminTable, type Column } from "@/components/admin/AdminTable";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fmtIso(iso: string | null): string {
  return iso ? iso.slice(0, 19).replace("T", " ") : "-";
}

function summarise(v: unknown): string {
  if (v === null || v === undefined) return "-";
  if (typeof v === "string") {
    return v.length > 120 ? `${v.slice(0, 120)}...` : v;
  }
  try {
    const j = JSON.stringify(v);
    return j.length > 120 ? `${j.slice(0, 120)}...` : j;
  } catch {
    return String(v);
  }
}

const columns: Column<AlertHistoryRow>[] = [
  {
    header: "Time",
    render: (h) => (
      <span className="font-mono text-xs text-text-secondary">
        {fmtIso(h.occurred_at)}
      </span>
    )
  },
  {
    header: "Route",
    render: (h) => <span className="font-mono text-xs">{h.route}</span>
  },
  {
    header: "Status",
    align: "right",
    render: (h) => (
      <span className="font-mono text-xs">{h.response_status ?? "-"}</span>
    )
  },
  {
    header: "Snapshot",
    render: (h) => (
      <span className="truncate text-xs text-text-muted">
        {summarise(h.after_snapshot)}
      </span>
    )
  }
];

export default async function AlertDetailPage({
  params
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement> {
  await requireAdmin();
  const { id } = await params;
  const { items } = await getAlertHistory(id);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          Alert: <span className="font-mono">{id}</span>
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Last 50 audit rows tagged with this condition_key. Cron entrypoints
          (route LIKE &lsquo;cron:%&rsquo; / &lsquo;edge:%&rsquo;) are matched
          via after_snapshot or request_body field.
        </p>
      </header>

      <AdminTable
        columns={columns}
        rows={items}
        keyOf={(h) => h.id}
        emptyTitle="No firings recorded"
        emptyHint="The Edge Function may not have stamped after_snapshot.condition_key yet."
      />
    </div>
  );
}
