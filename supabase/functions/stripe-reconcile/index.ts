// Phase 33 Plan 12 — stripe-reconcile Edge Function (D-07).
//
// Nightly Stripe reconciliation: fetch Balance Transactions for the last 7
// days, diff against public.stripe_payments, log drift rows to
// admin_audit_log, and flip alert_conditions_state.stripe_drift on material
// drift so 33-11's admin-alerts function picks it up on the next tick.
//
// Service_role usage is gated to Edge Functions per D-11. pg_cron scheduling
// of this endpoint is handled by 33-13 (Vault setup + cron migration).

import { listBalanceTransactions } from "./balance_transactions.ts";
import { type DbPaymentRow, diffTransactions } from "./diff.ts";
import { buildAlertState, buildAuditRows } from "./audit.ts";
import { createServiceRoleClient } from "../_shared/supabase_admin.ts";
import { requireServiceRole } from "../_shared/require_service_role.ts";

const WINDOW_DAYS = 7;

interface ResponseBody {
  run_id: string;
  window_from: number;
  window_to: number;
  stripe_rows: number;
  db_rows: number;
  drift_count: number;
  total_stripe_cents: number;
  total_db_cents: number;
  abs_delta_cents: number;
  is_material: boolean;
}

Deno.serve(async (req) => {
  // Phase 36 hard-disable: this function references public.stripe_payments
  // which was DROPPED in 20260427100000_phase36_payments_processor_swap.sql.
  // The cron schedule was removed in 20260427120000_unschedule_stripe_reconcile.sql.
  // The function survives on disk for git-history continuity, but any
  // invocation now would 500 on the first SELECT. Short-circuit early so
  // a stray invocation returns a clean envelope instead of a stack trace.
  return new Response(
    JSON.stringify({
      error: "deprecated",
      code: "stripe_reconcile_disabled_phase_36",
    }),
    { status: 410, headers: { "Content-Type": "application/json" } },
  );

  // only service_role / admin may invoke.
  // eslint-disable-next-line no-unreachable
  const denied = requireServiceRole(req);
  if (denied) return denied;

  const apiKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: "STRIPE_SECRET_KEY missing" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const to = Math.floor(Date.now() / 1000);
  const from = to - WINDOW_DAYS * 24 * 3600;
  const runId = crypto.randomUUID();
  const db = createServiceRoleClient();

  // 1. Fetch Stripe side (paginated).
  const stripeTxns = await listBalanceTransactions({ from, to, apiKey });

  // 2. Fetch DB side from stripe_payments. Window matches the Stripe query.
  const { data: dbRows, error: dbErr } = await db
    .from("stripe_payments")
    .select("id, stripe_charge_id, amount_cents, event_type, created_at")
    .gte("created_at", new Date(from * 1000).toISOString())
    .lte("created_at", new Date(to * 1000).toISOString());
  if (dbErr) throw dbErr;
  const dbPayments: DbPaymentRow[] = (dbRows ?? []).map((r) => ({
    id: r.id,
    stripe_charge_id: r.stripe_charge_id,
    amount_cents: r.amount_cents,
    event_type: r.event_type,
  }));

  // 3. Pure diff.
  const summary = diffTransactions(stripeTxns, dbPayments);

  // 4. Append one admin_audit_log row per drift row.
  //    Each row is route='cron:stripe_reconcile', verb='SYSTEM' (see audit.ts).
  if (summary.drift.length > 0) {
    const auditRows = buildAuditRows(summary.drift, runId, from, to);
    const { error: auditErr } = await db.from("admin_audit_log").insert(
      auditRows,
    );
    if (auditErr) {
      // Log but do not throw — failing to write audit rows must not
      // prevent the alert state from being updated; T-32-12-04 says
      // pg_cron run history is the dual observability backstop.
      console.error("admin_audit_log insert failed", auditErr);
    }
  }

  // 5. Flip alert_conditions_state.stripe_drift based on materiality.
  //    Note: when not firing this tick, we leave last_fired_at untouched so
  //    operators can still see when drift last fired. Helper returns null
  //    for last_fired_at, so we strip it from the upsert column list.
  const stateRow = buildAlertState(summary, runId, from, to);
  const upsertPayload: Record<string, unknown> = {
    condition_key: stateRow.condition_key,
    currently_firing: stateRow.currently_firing,
    last_checked_at: stateRow.last_checked_at,
    last_payload: stateRow.last_payload,
  };
  if (stateRow.last_fired_at !== null) {
    upsertPayload.last_fired_at = stateRow.last_fired_at;
  }
  const { error: stateErr } = await db
    .from("alert_conditions_state")
    .upsert(upsertPayload, { onConflict: "condition_key" });
  if (stateErr) {
    console.error("alert_conditions_state upsert failed", stateErr);
  }

  const body: ResponseBody = {
    run_id: runId,
    window_from: from,
    window_to: to,
    stripe_rows: stripeTxns.length,
    db_rows: dbPayments.length,
    drift_count: summary.drift.length,
    total_stripe_cents: summary.total_stripe_cents,
    total_db_cents: summary.total_db_cents,
    abs_delta_cents: summary.abs_delta_cents,
    is_material: summary.isMaterial,
  };
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });
});
