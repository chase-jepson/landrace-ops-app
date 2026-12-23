// Phase 33-17 Task 3a — /admin/reports list (SC #6).
//
// RSC. Pulls comparison_runs via listReports() and renders a compact
// AdminTable with FilterChips (status select + free-text search). Row click
// drills into /admin/reports/[id] for the timing breakdown.
//
// runtime = "nodejs" because the (admin) layout is nodejs-only and this RSC
// imports from web-next/lib/admin/* (server-only). The CI guard
// scripts/assert_admin_isolation.ts keeps this page off the public bundle.

import type { ReactElement } from "react";
import { listReports, type ReportRow } from "@/lib/admin/client";
import { AdminTable, type Column } from "@/components/admin/AdminTable";
import { FilterChips } from "@/components/admin/FilterChips";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type SearchParams = Record<string, string | string[] | undefined>;

function s(val: string | string[] | undefined): string | undefined {
  return typeof val === "string" ? val : undefined;
}

function fmtCents(n: number): string {
  return `$${(n / 100).toFixed(2)}`;
}

function fmtIso(iso: string | null): string {
  return iso ? iso.slice(0, 19).replace("T", " ") : "-";
}

const columns: Column<ReportRow>[] = [
  {
    header: "Run",
    render: (r) => (
      <span className="font-mono text-xs">{r.id.slice(0, 8)}</span>
    )
  },
  {
    header: "Status",
    sortKey: "status",
    render: (r) => <span className="font-semibold">{r.status}</span>
  },
  {
    header: "User",
    render: (r) =>
      r.user_email ? (
        <span className="text-xs text-text-secondary">{r.user_email}</span>
      ) : r.user_id ? (
        <span className="font-mono text-xs text-text-muted">
          {r.user_id.slice(0, 8)}
        </span>
      ) : (
        <span className="text-text-muted">anon</span>
      )
  },
  {
    header: "Tier",
    render: (r) =>
      r.tier ? (
        <span className="font-mono text-xs text-text-secondary">{r.tier}</span>
      ) : (
        <span className="text-text-muted">-</span>
      )
  },
  {
    header: "Cost",
    align: "right",
    render: (r) => <span className="font-mono">{fmtCents(r.cost_cents)}</span>
  },
  {
    header: "Competitors",
    align: "right",
    render: (r) => (
      <span className="font-mono text-xs">
        {r.competitors_read}/{r.competitors_total}
      </span>
    )
  },
  {
    header: "Created",
    sortKey: "created_at",
    render: (r) => (
      <span className="font-mono text-xs text-text-secondary">
        {fmtIso(r.created_at)}
      </span>
    )
  }
];

export default async function ReportsPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}): Promise<ReactElement> {
  await requireAdmin();
  const params = await searchParams;
  const { items, next_cursor } = await listReports({
    cursor: s(params.cursor),
    status: s(params.status),
    search: s(params.search)
  });

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          Reports
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Every comparison run with its current status, cost, and competitor
          coverage. Click a row for the per-stage timing breakdown.
        </p>
      </header>

      <FilterChips
        basePath="/admin/reports"
        fields={[
          {
            key: "search",
            label: "search",
            type: "text",
            placeholder: "run id, status, tier"
          },
          {
            key: "status",
            label: "status",
            type: "select",
            options: [
              { value: "pending", label: "pending" },
              { value: "reading", label: "reading" },
              { value: "scoring", label: "scoring" },
              { value: "completed", label: "completed" },
              { value: "failed", label: "failed" }
            ]
          }
        ]}
      />

      <AdminTable
        columns={columns}
        rows={items}
        keyOf={(r) => r.id}
        rowHref={(r) => `/admin/reports/${r.id}`}
        nextCursor={next_cursor}
        basePath="/admin/reports"
        emptyTitle="No runs match these filters"
        emptyHint="Clear filters or check back after the next paid run."
      />
    </div>
  );
}
