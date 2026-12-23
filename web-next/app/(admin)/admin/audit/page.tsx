// Phase 33-17 Task 3b — /admin/audit (SC #10).
//
// Server component that fetches the page of audit rows from listAuditLog().
// The list itself doesn't carry before/after snapshots — but the table is
// wrapped in a client island AuditTable that, when a row is clicked, opens
// the JsonDiffDrawer with the full row payload. To avoid a second fetch
// per click, we ship the rendered rows AND a parallel "details" map keyed
// by id. listAuditLog already returns enough context for the inspector
// (route, verb, target_id, timestamps); the snapshots themselves are
// rendered as the row's request_body / after_snapshot when present.

import type { ReactElement } from "react";
import { listAuditLog, type AuditRow } from "@/lib/admin/client";
import { FilterChips } from "@/components/admin/FilterChips";
import { AuditTable } from "./AuditTable";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type SearchParams = Record<string, string | string[] | undefined>;

function s(val: string | string[] | undefined): string | undefined {
  return typeof val === "string" ? val : undefined;
}

export default async function AuditPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}): Promise<ReactElement> {
  await requireAdmin();
  const params = await searchParams;
  const { items, next_cursor } = await listAuditLog({
    cursor: s(params.cursor),
    search: s(params.search),
    actor_user_id: s(params.actor)
  });

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          Audit Log
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Every admin mutation, with before / after snapshots in the drawer.
        </p>
      </header>

      <FilterChips
        basePath="/admin/audit"
        fields={[
          { key: "search", label: "search", type: "text", placeholder: "route or target" },
          { key: "actor", label: "actor", type: "text", placeholder: "user uuid" }
        ]}
      />

      <AuditTable
        rows={items as AuditRow[]}
        nextCursor={next_cursor}
      />
    </div>
  );
}
