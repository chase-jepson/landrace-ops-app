// Phase 33-16 Task 1 — generic admin data table.
//
// Visual contract from 33-UI-SPEC §AdminTable: compact 32px rows, mono
// timestamps, hover emphasis, rounded-lg + neutral-900 surface so the table
// reads as a sibling to ProductGrid without sharing code.
//
// Column shape:
//   - render(row) is called for every row; sortKey enables the URL-param
//     sort toggle (handled inside ColumnHeader).
//   - rowHref makes each row clickable. Cells are wrapped in <Link> so
//     cmd+click opens in a new tab natively.
//   - nextCursor + basePath enable a single-shot "Next page →" link.
//
// SC #14: this module is server-renderable (no "use client") but
// ColumnHeader is a client island. Importing AdminTable into a public
// client surface would still pull ColumnHeader and FilterChips into the
// public bundle — the isolation guard catches that path.

import type { ReactNode, ReactElement } from "react";
import Link from "next/link";
import { ColumnHeader } from "./ColumnHeader";
import { EmptyState } from "./EmptyState";

export interface Column<T> {
  header: string;
  sortKey?: string;
  align?: "left" | "right" | "center";
  render: (row: T) => ReactNode;
}

export interface AdminTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  keyOf: (row: T) => string;
  rowHref?: (row: T) => string;
  nextCursor?: string | null;
  basePath?: string;
  emptyTitle?: string;
  emptyHint?: string;
}

export function AdminTable<T>({
  columns,
  rows,
  keyOf,
  rowHref,
  nextCursor,
  basePath,
  emptyTitle = "No results",
  emptyHint
}: AdminTableProps<T>): ReactElement {
  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} hint={emptyHint} />;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-bg-elevated">
      <table className="w-full">
        <thead className="border-b border-border bg-bg-elevated/50">
          <tr>
            {columns.map((c, i) => (
              <ColumnHeader
                key={i}
                label={c.header}
                sortKey={c.sortKey}
                align={c.align}
              />
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => {
            const href = rowHref ? rowHref(row) : null;
            return (
              <tr
                key={keyOf(row)}
                className="transition-colors hover:bg-surface-1/50"
              >
                {columns.map((c, i) => {
                  const alignClass =
                    c.align === "right"
                      ? "text-right"
                      : c.align === "center"
                        ? "text-center"
                        : "";
                  return (
                    <td
                      key={i}
                      className={`px-4 py-2 text-sm text-text-primary ${alignClass}`}
                      style={{ height: "var(--admin-row-compact, 32px)" }}
                    >
                      {href ? (
                        <Link href={href} className="block h-full w-full">
                          {c.render(row)}
                        </Link>
                      ) : (
                        c.render(row)
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {nextCursor && basePath ? (
        <div className="border-t border-border px-4 py-2 text-right">
          <Link
            href={`${basePath}?cursor=${encodeURIComponent(nextCursor)}`}
            className="font-mono text-xs text-emerald-400 hover:text-emerald-300"
          >
            Next page →
          </Link>
        </div>
      ) : null}
    </div>
  );
}
