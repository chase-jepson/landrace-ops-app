// Pure condition evaluators for the admin-alerts Edge Function.
//
// Each evaluator returns `{ firing, context }` — `firing` drives the
// dedup/email decision in `index.ts`; `context` is included in the alert
// payload (Resend body + alert_conditions_state.last_payload) so the
// recipient sees what triggered.
//
// Condition keys must match the rows seeded by 33-03 in
// `alert_conditions_state` so upserts hit existing rows:
//   - stripe_dispute_created
//   - paid_run_failed
//   - api_5xx_rate_high
//
// Note: the 33-11 plan body referenced `error_rate_5xx` for the 5xx
// condition, but the migration seeded `api_5xx_rate_high` (Rule 3
// deviation — align with the deployed table to avoid orphan upserts).

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.104.0";

export type ConditionKey =
  | "stripe_dispute_created"
  | "paid_run_failed"
  | "api_5xx_rate_high";

export interface ConditionResult {
  firing: boolean;
  context: Record<string, unknown>;
}

const ERROR_5XX_THRESHOLD = 5;
const LOOKBACK_60_MIN_MS = 60 * 60 * 1000;

export async function evalStripeDisputeCreated(
  db: SupabaseClient,
): Promise<ConditionResult> {
  // Phase 36: stripe_payments is replaced by payments. Refunds are still
  // the dispute-adjacent signal we surface (we don't subscribe to processor
  // dispute events directly). Filter to authorize_net for now; expand if
  // we add processors.
  const since = new Date(Date.now() - LOOKBACK_60_MIN_MS).toISOString();
  const { data, error } = await db
    .from("payments")
    .select(
      "id, external_charge_id, amount_cents, refund_reason, status, updated_at",
    )
    .eq("status", "refunded")
    .gte("updated_at", since)
    .order("updated_at", { ascending: false })
    .limit(10);
  if (error) throw error;
  const rows = data ?? [];
  return {
    firing: rows.length > 0,
    context: { count: rows.length, refunds: rows, since },
  };
}

export async function evalPaidRunFailed(
  db: SupabaseClient,
): Promise<ConditionResult> {
  // Phase 35 punchlist (33-13b): comparison_runs uses `tier` ('free' /
  // 'paid'), `home_dispensary_id`, and `completed_at`. The original
  // evaluator referenced `teaser_only`, `home_store_id`, `cost_cents`,
  // `finished_at` — none of which exist on the deployed table.
  // `cost_cents` lives on stripe_payments; not worth a join here when
  // the alert just needs a failure count.
  const since = new Date(Date.now() - LOOKBACK_60_MIN_MS).toISOString();
  const { data, error } = await db
    .from("comparison_runs")
    .select("id, user_id, home_dispensary_id, status, completed_at")
    .eq("tier", "paid")
    .eq("status", "failed")
    .gte("completed_at", since)
    .order("completed_at", { ascending: false })
    .limit(10);
  if (error) throw error;
  const rows = data ?? [];
  return {
    firing: rows.length > 0,
    context: { count: rows.length, runs: rows, since },
  };
}

export async function evalErrorRate5xx(
  db: SupabaseClient,
): Promise<ConditionResult> {
  // metrics_hourly (33-03 + 33-08). The hourly rollup writes
  // `errors_count_<level>` per bucket. We treat the latest bucket's
  // `errors_count_error` count as the live signal — fires when it crosses
  // the threshold. This intentionally mirrors what the /admin/system page
  // surfaces, so an alert is always reproducible from the dashboard.
  const { data, error } = await db
    .from("metrics_hourly")
    .select("metric, hour_bucket, value")
    .eq("metric", "errors_count_error")
    .order("hour_bucket", { ascending: false })
    .limit(1);
  if (error) throw error;
  const latest = (data ?? [])[0] as
    | { metric: string; hour_bucket: string; value: number }
    | undefined;
  const v = typeof latest?.value === "number" ? latest.value : 0;
  return {
    firing: v >= ERROR_5XX_THRESHOLD,
    context: {
      bucket: latest?.hour_bucket ?? null,
      value: v,
      threshold: ERROR_5XX_THRESHOLD,
    },
  };
}

export const ALL_CONDITIONS: Record<
  ConditionKey,
  (db: SupabaseClient) => Promise<ConditionResult>
> = {
  stripe_dispute_created: evalStripeDisputeCreated,
  paid_run_failed: evalPaidRunFailed,
  api_5xx_rate_high: evalErrorRate5xx,
};
