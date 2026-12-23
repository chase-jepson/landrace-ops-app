"use server";

// Phase 30.1-03 ─ original toggleFlag server action.
// Phase 33-15 Task 3 ─ relocated into the (admin) route group + audit-logged.
//
// The original 30.1-03 implementation enforced 3 admin gates:
//   1. Zod / Set allowlist on the flag key (request shape).
//   2. supabase.auth.getUser() so we know who the actor is.
//   3. user_profiles.role re-check (RLS on feature_flags is the 4th gate).
// All three are preserved verbatim. The (admin)/admin/layout.tsx requireAdmin
// gate is the 5th defense (notFound for non-admins) but it runs in the page
// graph, not server-action-graph, so the in-action checks remain mandatory.
//
// What's new:
//   - Allowlist expanded from the 2 launch-readiness flags (30.1-00) to all 6
//     seed flags (4 from 33-03 + 2 from 30.1-00). Every key currently seeded
//     in the feature_flags table is toggleable from the admin UI.
//   - writeAdminAudit() runs after a successful mutation, capturing actor,
//     action='feature_flag.toggle', target=<key>, before/after values. Non-
//     audited paths (validation reject, role mismatch, DB failure) are NOT
//     audit-logged because no state change occurred.
//   - revalidatePath('/', 'layout') is preserved so middleware re-evaluates
//     route gates immediately after a flip.

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase-server";
import { writeAdminAudit } from "@/lib/admin/audit";

export type ToggleFlagResult =
  | { ok: true; value: boolean }
  | { ok: false; error: string };

// Six seed flags currently in public.feature_flags (33-03 + 30.1-00). The Zod
// enum doubles as the runtime allowlist; any other key short-circuits before
// touching auth / DB.
const FlagKey = z.enum([
  "disable_paid_runs",
  "disable_new_signups",
  "market_scan_enabled",
  "curated_catalog_enabled",
  "trivia_enabled"
]);

export async function toggleFlag(key: string): Promise<ToggleFlagResult> {
  // Gate 1: shape allowlist.
  const parsed = FlagKey.safeParse(key);
  if (!parsed.success) return { ok: false, error: "unknown_flag" };
  const flagKey = parsed.data;

  const supabase = await createServerClient();

  // Gate 2: authenticated session.
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "not_authenticated" };

  // Gate 3: admin role re-check. RLS on feature_flags also gates writes via
  // public.is_admin(), but the re-check here gives a clean error envelope
  // before we do the SELECT-then-UPDATE round-trip.
  const { data: profile } = await supabase
    .from("user_profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profile?.role !== "admin") return { ok: false, error: "not_admin" };

  // Read previous value to flip + provide the audit-row before-snapshot.
  const { data: current } = await supabase
    .from("feature_flags")
    .select("value")
    .eq("key", flagKey)
    .maybeSingle();
  const before = current?.value === true;
  const next = !before;

  const startedAt = Date.now();
  const { error } = await supabase
    .from("feature_flags")
    .update({
      value: next,
      updated_by: user.id,
      updated_at: new Date().toISOString()
    })
    .eq("key", flagKey);
  if (error) return { ok: false, error: "update_failed" };

  // Audit AFTER the successful mutation — failures above leave audit_log
  // alone because no state actually changed. Insert is best-effort: a failure
  // here logs to console.error but does NOT fail the legitimate toggle (per
  // withAdminAudit's contract for /api/admin/* and writeAdminAudit's docstring).
  await writeAdminAudit({
    actor_user_id: user.id,
    action: "feature_flag.toggle",
    target_id: flagKey,
    before,
    after: next,
    response_status: 200,
    duration_ms: Date.now() - startedAt
  });

  // Flag changes affect middleware decisions on /, /market-scan, /curated-catalog
  // and any future route that branches on a flag. Layout-scope revalidation
  // catches every nested page in one call.
  revalidatePath("/", "layout");

  return { ok: true, value: next };
}
