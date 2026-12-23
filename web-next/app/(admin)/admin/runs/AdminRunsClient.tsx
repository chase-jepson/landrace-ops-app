"use client";

import { useState, type ReactElement } from "react";
import { AdminRunRow } from "@/components/admin/AdminRunRow";
import type { AdminRun, ListAdminRunsResponse } from "@/lib/admin/api";

interface AdminRunsClientProps {
  initialPage: ListAdminRunsResponse;
}

export function AdminRunsClient({
  initialPage,
}: AdminRunsClientProps): ReactElement {
  const [pageData, setPageData] = useState(initialPage);
  const [message, setMessage] = useState<string | null>(null);

  function updateRow(runId: string, patch: Partial<AdminRun>): void {
    setPageData((prev) => ({
      ...prev,
      runs: prev.runs.map((r) => (r.run_id === runId ? { ...r, ...patch } : r)),
    }));
  }

  if (pageData.runs.length === 0) {
    return (
      <div className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-8 text-center">
        <h2 className="text-xl leading-7 font-semibold text-text-primary">
          No runs yet.
        </h2>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          Runs will appear here as operators queue comparisons.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {message ? (
        <p
          className="text-xs leading-5 text-text-secondary"
          data-testid="admin-runs-message"
        >
          {message}
        </p>
      ) : null}
      <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-bg-elevated">
        <table className="w-full text-sm leading-6 text-text-primary">
          <thead>
            <tr className="text-left text-xs leading-5 text-text-secondary">
              <th scope="col" className="px-4 pb-2 pt-4">
                Run
              </th>
              <th scope="col" className="pb-2 pt-4 pr-4">
                Status
              </th>
              <th scope="col" className="pb-2 pt-4 pr-4">
                Owner
              </th>
              <th scope="col" className="pb-2 pt-4 pr-4">
                Home store
              </th>
              <th scope="col" className="pb-2 pt-4 pr-4">
                Cost
              </th>
              <th scope="col" className="pb-2 pt-4 pr-4">
                Queued
              </th>
              <th scope="col" className="pb-2 pt-4 pr-4">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {pageData.runs.map((row) => (
              <AdminRunRow
                key={row.run_id}
                row={row}
                onRowChange={(patch) => updateRow(row.run_id, patch)}
                onMessage={setMessage}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
