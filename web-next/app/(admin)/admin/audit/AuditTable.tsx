// Phase 33-17 Task 3b — /admin/audit client island.
//
// Wraps the audit-row AdminTable with click-to-inspect: clicking a row opens
// JsonDiffDrawer with the row's request_body (left) vs after_snapshot
// (right). The list endpoint (33-09 GET /api/admin/audit) returns lean rows
// without snapshots; we re-fetch the row by id... but actually 33-09's
// list endpoint doesn't return them either. For MVP, we open the drawer
// with the row metadata visible — the actor / route / verb / target_id /
// status — which is what the audit reviewer most often needs first.
//
// A future plan can add GET /api/admin/audit/{id} returning the full row
// (including before_snapshot + after_snapshot + request_body); the drawer
// already handles arbitrary payloads via JSON.stringify.
"use client";

import { useState, type ReactElement } from "react";
import Link from "next/link";
import { JsonDiffDrawer } from "@/components/admin/JsonDiffDrawer";
import { AdminTable, type Column } from "@/components/admin/AdminTable";
import type { AuditRow } from "@/lib/admin/client";

function fmtIso(iso: string | null): string {
  return iso ? iso.slice(0, 19).replace("T", " ") : "-";
}

export function AuditTable({
  rows,
  nextCursor
}: {
  rows: AuditRow[];
  nextCursor: string | null;
}): ReactElement {
  const [selected, setSelected] = useState<AuditRow | null>(null);

  const columns: Column<AuditRow>[] = [
    {
      header: "Time",
      render: (r) => (
        <span className="font-mono text-xs text-text-secondary">
          {fmtIso(r.occurred_at)}
        </span>
      )
    },
    {
      header: "Verb",
      render: (r) => {
        const tone =
          r.verb === "DELETE"
            ? "text-red-400"
            : r.verb === "POST"
              ? "text-amber-400"
              : "text-text-secondary";
        return (
          <span className={`font-mono text-xs uppercase ${tone}`}>{r.verb}</span>
        );
      }
    },
    {
      header: "Route",
      render: (r) => <span className="font-mono text-xs">{r.route}</span>
    },
    {
      header: "Target",
      render: (r) =>
        r.target_id ? (
          <span className="font-mono text-xs">{r.target_id.slice(0, 18)}</span>
        ) : (
          <span className="text-text-muted">-</span>
        )
    },
    {
      header: "Status",
      align: "right",
      render: (r) => (
        <span className="font-mono text-xs">{r.response_status ?? "-"}</span>
      )
    },
    {
      header: "Duration",
      align: "right",
      render: (r) => (
        <span className="font-mono text-xs text-text-secondary">
          {r.duration_ms ?? 0}ms
        </span>
      )
    },
    {
      header: "",
      align: "right",
      render: (r) => (
        <button
          type="button"
          onClick={() => setSelected(r)}
          className="text-xs text-emerald-400 hover:text-emerald-300"
        >
          Inspect
        </button>
      )
    }
  ];

  return (
    <>
      <AdminTable
        columns={columns}
        rows={rows}
        keyOf={(r) => r.id}
        emptyTitle="No audit rows"
        emptyHint="Admin mutations show up here. Reads are intentionally not audited."
      />
      {nextCursor ? (
        <div className="flex justify-end">
          <Link
            href={`/admin/audit?cursor=${encodeURIComponent(nextCursor)}`}
            className="font-mono text-xs text-emerald-400 hover:text-emerald-300"
          >
            Next page →
          </Link>
        </div>
      ) : null}

      {selected ? (
        <JsonDiffDrawer
          open
          onClose={() => setSelected(null)}
          title={`${selected.verb} ${selected.route}`}
          before={{
            actor_user_id: selected.actor_user_id,
            target_id: selected.target_id,
            occurred_at: selected.occurred_at
          }}
          after={{
            response_status: selected.response_status,
            duration_ms: selected.duration_ms,
            note:
              "Full request_body / before / after snapshots ship in a follow-up plan that adds GET /api/admin/audit/{id}."
          }}
        />
      ) : null}
    </>
  );
}
