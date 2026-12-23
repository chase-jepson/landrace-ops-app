// Pure builders for the side effects of stripe-reconcile.
// Kept separate from index.ts so they can be unit tested without booting
// Deno.serve or holding a Supabase client.

import type { DiffSummary, DriftRow } from "./diff.ts";

export interface AuditRow {
  actor_user_id: string | null;
  route: string;
  verb: "SYSTEM";
  request_body: unknown;
  target_id: string | null;
  before_snapshot: unknown;
  after_snapshot: unknown;
  response_status: number;
  duration_ms: number;
  occurred_at: string;
}

export interface AlertStateRow {
  condition_key: "stripe_drift";
  currently_firing: boolean;
  last_fired_at: string | null;
  last_checked_at: string;
  last_payload: unknown;
}

/**
 * Build one admin_audit_log row per drift row.
 *
 * verb='SYSTEM' is the canonical cron actor per the
 * 20260424012000_admin_audit_log.sql CHECK constraint
 * (POST | PATCH | PUT | DELETE | SYSTEM).
 *
 * before_snapshot=db_side and after_snapshot=stripe_side so /admin/revenue
 * drift page can render both columns side-by-side.
 */
export function buildAuditRows(
  drift: DriftRow[],
  runId: string,
  windowFrom: number,
  windowTo: number,
): AuditRow[] {
  const occurredAt = new Date().toISOString();
  return drift.map((d) => ({
    actor_user_id: null,
    route: "cron:stripe_reconcile",
    verb: "SYSTEM" as const,
    request_body: {
      run_id: runId,
      window_from: windowFrom,
      window_to: windowTo,
      side: d.side,
      abs_cents_delta: d.abs_cents_delta,
    },
    target_id: d.stripe_id ?? d.db_id,
    before_snapshot: d.db_side,
    after_snapshot: d.stripe_side,
    response_status: 200,
    duration_ms: 0,
    occurred_at: occurredAt,
  }));
}

/**
 * Build the alert_conditions_state upsert payload for the stripe_drift row.
 *
 * Material drift flips currently_firing=true with last_fired_at=now() so
 * 33-11's admin-alerts function picks it up on the next tick. Sub-material
 * runs flip currently_firing=false (auto-resolve), with last_fired_at left
 * null on this row — the caller is expected to omit last_fired_at from the
 * UPSERT update column list when not firing, preserving the prior fire ts.
 */
export function buildAlertState(
  summary: DiffSummary,
  runId: string,
  windowFrom: number,
  windowTo: number,
): AlertStateRow {
  const now = new Date().toISOString();
  return {
    condition_key: "stripe_drift",
    currently_firing: summary.isMaterial,
    last_fired_at: summary.isMaterial ? now : null,
    last_checked_at: now,
    last_payload: {
      run_id: runId,
      total_stripe_cents: summary.total_stripe_cents,
      total_db_cents: summary.total_db_cents,
      abs_delta_cents: summary.abs_delta_cents,
      drift_count: summary.drift.length,
      window_from: windowFrom,
      window_to: windowTo,
    },
  };
}
