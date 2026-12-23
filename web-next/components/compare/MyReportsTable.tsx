import Link from "next/link";
import type { ReactElement } from "react";

export interface MyReportsRow {
  id: string;
  created_at: string;
  status: string;
  store_name: string | null;
  store_city: string | null;
  store_state: string | null;
}

interface MyReportsTableProps {
  rows: MyReportsRow[];
}

const PROCESSING_STATUSES = new Set([
  "pending",
  "paid",
  "reading",
  "scoring",
]);

interface StatusPresentation {
  label: string;
  href: string | null;
  tone: "default" | "muted" | "warn";
  ariaLabel: string;
}

function presentStatus(status: string, runId: string): StatusPresentation {
  if (status === "completed") {
    return {
      label: "Completed",
      href: `/market-scan/report/${runId}?tab=summary`,
      tone: "default",
      ariaLabel: "View report",
    };
  }
  if (PROCESSING_STATUSES.has(status)) {
    return {
      label: "Processing",
      href: `/market-scan/processing/${runId}`,
      tone: "default",
      ariaLabel: "View progress",
    };
  }
  if (status === "refunded") {
    return { label: "Refunded", href: null, tone: "muted", ariaLabel: "" };
  }
  if (status === "failed") {
    return { label: "Failed", href: null, tone: "warn", ariaLabel: "" };
  }
  return { label: status, href: null, tone: "muted", ariaLabel: "" };
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

/**
 * Pure presentation. Renders the empty layout when `rows` is empty (table
 * structure with a single "no runs yet" row) so the layout doesn't shift
 * between empty and populated states. Page-level empty-state CTA copy
 * lives one level up (in /market-scan/my-reports/page.tsx + its client
 * wrapper) so it can launch the wizard modal in place.
 */
export function MyReportsTable({ rows }: MyReportsTableProps): ReactElement {
  return (
    <div
      className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-bg-elevated"
      data-testid="my-reports-table"
    >
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-muted">
            <th className="px-4 py-3 font-medium">Date</th>
            <th className="px-4 py-3 font-medium">Store</th>
            <th className="px-4 py-3 font-medium">City</th>
            <th className="px-4 py-3 font-medium">State</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={6}
                className="px-4 py-8 text-center text-sm text-text-muted"
              >
                No reports match these filters.
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const status = presentStatus(row.status, row.id);
              const toneClass =
                status.tone === "warn"
                  ? "text-warn"
                  : status.tone === "muted"
                    ? "text-text-muted"
                    : "text-text-primary";
              return (
                <tr
                  key={row.id}
                  className="border-b border-border last:border-b-0"
                >
                  <td className="px-4 py-3 text-text-primary">
                    {formatDate(row.created_at)}
                  </td>
                  <td className="px-4 py-3 text-text-primary">
                    {row.store_name ?? "Unknown store"}
                  </td>
                  <td className="px-4 py-3 text-text-secondary">
                    {row.store_city ?? "-"}
                  </td>
                  <td className="px-4 py-3 text-text-secondary">
                    {row.store_state ?? "-"}
                  </td>
                  <td className={`px-4 py-3 ${toneClass}`}>{status.label}</td>
                  <td className="px-4 py-3 text-right">
                    {status.href ? (
                      <Link
                        href={status.href}
                        className="text-mint underline-offset-2 hover:underline"
                      >
                        {status.ariaLabel}
                      </Link>
                    ) : null}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
