// Phase 30.1-03 ─ original feature-flags surface.
// Phase 33-15 Task 3 ─ relocated into the (admin) route group.
//
// The page calls requireAdmin() itself. The layout runs the same check, but
// Next.js can render a page without its layout, and this page reads with the
// service-role client. The toggleFlag server action re-checks the role too.
//
// We keep the original design-token markup (bg-bg-elevated, text-text-*,
// var(--radius-card)) so the page still themes via the four landrace
// themes; the AdminShell wraps it in dark-neutral chrome but the inner card
// stack remains theme-aware.
//
// Allowlist expanded from the 2 launch-readiness flags to all 6 seed flags
// (4 from 33-03 + 2 from 30.1-00) so admins can toggle every flag in one place.

import type { ReactElement } from "react";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { FlagToggle } from "./FlagToggle";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

// Explicit ordered list — controls render order in the UI. The two launch-
// readiness flags appear last so the bigger kill-switch flags sit at the top
// where they're easiest to find during an incident.
const ALL_FLAGS = [
  "disable_paid_runs",
  "disable_new_signups",
  "market_scan_enabled",
  "curated_catalog_enabled",
  "trivia_enabled"
] as const;

interface FlagRow {
  key: string;
  value: boolean;
  description: string | null;
  updated_at: string | null;
}

export default async function FeatureFlagsPage(): Promise<ReactElement> {
  await requireAdmin();
  // Service-role client: the description column is REVOKE'd from anon and
  // authenticated (ECC supabase/M-9) so admin pages must use service-role
  // to project it. requireAdmin() above must run first.
  const supabase = createServiceRoleClient();

  const { data: rawRows } = await supabase
    .from("feature_flags")
    .select("key, value, description, updated_at")
    .in("key", [...ALL_FLAGS]);

  const byKey = new Map<string, FlagRow>();
  for (const r of rawRows ?? []) {
    const key = r.key as string;
    byKey.set(key, {
      key,
      value: r.value === true,
      description: (r.description as string | null) ?? null,
      updated_at: (r.updated_at as string | null) ?? null
    });
  }

  // Render in the explicit ALL_FLAGS order so the surface is stable across
  // reloads regardless of insertion order in the table. Missing rows render
  // as default-OFF placeholders (a fresh DB without seeds).
  const rows: FlagRow[] = ALL_FLAGS.map(
    (key) =>
      byKey.get(key) ?? {
        key,
        value: false,
        description: null,
        updated_at: null
      }
  );

  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-8">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Admin
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-text-primary">
          Feature Flags
        </h1>
        <p className="mt-2 text-sm text-text-secondary">
          Toggle product visibility and runtime kill-switches. Admins always see every
          product regardless of flag state.
        </p>
      </header>

      <ul className="flex flex-col gap-3">
        {rows.map((flag) => (
          <li
            key={flag.key}
            className="flex items-center justify-between rounded-[var(--radius-card)] border border-border bg-bg-elevated px-5 py-4"
          >
            <div className="flex flex-col">
              <span className="text-sm font-medium text-text-primary">{flag.key}</span>
              {flag.description ? (
                <span className="mt-1 text-xs text-text-secondary">
                  {flag.description}
                </span>
              ) : null}
              {flag.updated_at ? (
                <span className="mt-1 text-[11px] text-text-muted">
                  Updated {new Date(flag.updated_at).toLocaleString()}
                </span>
              ) : null}
            </div>
            <FlagToggle flagKey={flag.key} initialEnabled={flag.value} />
          </li>
        ))}
      </ul>
    </div>
  );
}
