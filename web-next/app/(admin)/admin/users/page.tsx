// Phase 33-16 Task 3 — /admin/users list page (SC #5).
//
// Renders FilterChips for the bookmarkable filter set (search, signup date
// range), then an AdminTable with row-level click-through to the user 360
// detail page. Cursor pagination via the AdminTable's built-in next-page
// link.
//
// Server Component (no "use client"). The FilterChips island below is
// client-only and lives under components/admin/* per the SC #14 isolation
// boundary.

import type { ReactElement } from "react";
import { listUsers, type UserRow } from "@/lib/admin/client";
import { AdminTable, type Column } from "@/components/admin/AdminTable";
import { FilterChips } from "@/components/admin/FilterChips";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function fmtCents(n: number): string {
  return `$${(n / 100).toFixed(2)}`;
}

function fmtDate(iso: string): string {
  return iso ? iso.slice(0, 10) : "-";
}

function s(val: string | string[] | undefined): string | undefined {
  return typeof val === "string" ? val : undefined;
}

const COLUMNS: Column<UserRow>[] = [
  {
    header: "Email",
    sortKey: "email",
    render: (u) => <span className="font-semibold">{u.email || "-"}</span>
  },
  {
    header: "Name",
    render: (u) =>
      u.display_name ?? <span className="text-text-muted">-</span>
  },
  {
    header: "Signup",
    sortKey: "signup_at",
    render: (u) => (
      <span className="font-mono text-xs">{fmtDate(u.signup_at)}</span>
    )
  },
  {
    header: "Last active",
    sortKey: "last_active_at",
    render: (u) => (
      <span className="font-mono text-xs">
        {u.last_active_at ? fmtDate(u.last_active_at) : "-"}
      </span>
    )
  },
  {
    header: "Tools",
    render: (u) =>
      u.tools_used.length === 0 ? (
        <span className="text-text-muted">-</span>
      ) : (
        <div className="flex gap-1">
          {u.tools_used.map((t) => (
            <span
              key={t}
              className="rounded border border-border px-1 font-mono text-[10px] text-text-secondary"
            >
              {t}
            </span>
          ))}
        </div>
      )
  },
  {
    header: "Spend",
    align: "right",
    sortKey: "total_spend_cents",
    render: (u) => (
      <span className="font-mono">{fmtCents(u.total_spend_cents)}</span>
    )
  }
];

export default async function UsersPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}): Promise<ReactElement> {
  await requireAdmin();
  const params = await searchParams;
  const result = await listUsers({
    cursor: s(params.cursor),
    search: s(params.search),
    signup_from: s(params.signup_from),
    signup_to: s(params.signup_to)
  });

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          Users
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Everyone who has signed up, plus activity and spend.
        </p>
      </header>

      <FilterChips
        basePath="/admin/users"
        fields={[
          {
            key: "search",
            label: "search",
            type: "text",
            placeholder: "email or name"
          },
          { key: "signup_from", label: "signup from", type: "date" },
          { key: "signup_to", label: "signup to", type: "date" }
        ]}
      />

      <AdminTable
        columns={COLUMNS}
        rows={result.items}
        keyOf={(u) => u.id}
        rowHref={(u) => `/admin/users/${u.id}`}
        nextCursor={result.next_cursor}
        basePath="/admin/users"
        emptyTitle="No users match"
        emptyHint="Try removing a filter or clearing the search."
      />
    </div>
  );
}
