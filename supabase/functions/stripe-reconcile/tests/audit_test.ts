import { assertEquals } from "std/assert";
import { buildAlertState, buildAuditRows } from "../audit.ts";
import type { DriftRow } from "../diff.ts";

const driftRow = (over: Partial<DriftRow> = {}): DriftRow => ({
  side: "stripe_only",
  stripe_id: "txn_a",
  db_id: null,
  abs_cents_delta: 1000,
  stripe_side: {
    id: "txn_a",
    amount: 1000,
    fee: 30,
    net: 970,
    currency: "usd",
    type: "charge",
    source: "ch_a",
    created: 1700000000,
    status: "available",
    reporting_category: "charge",
  },
  db_side: null,
  ...over,
});

Deno.test("buildAuditRows produces one SYSTEM row per drift row", () => {
  const drift = [driftRow(), driftRow({ side: "db_only", stripe_id: null, db_id: "p1" })];
  const rows = buildAuditRows(drift, "run-uuid", 1000, 2000);
  assertEquals(rows.length, 2);
  assertEquals(rows[0].route, "cron:stripe_reconcile");
  assertEquals(rows[0].verb, "SYSTEM");
  assertEquals(rows[0].response_status, 200);
  assertEquals(rows[0].actor_user_id, null);
  assertEquals(rows[0].target_id, "txn_a");
  assertEquals(rows[1].target_id, "p1");
});

Deno.test("buildAuditRows captures both sides as snapshots", () => {
  const drift = [driftRow({ side: "amount_mismatch", stripe_id: "txn_a", db_id: "p1" })];
  const rows = buildAuditRows(drift, "run-uuid", 1000, 2000);
  // before_snapshot = db_side, after_snapshot = stripe_side
  assertEquals(rows[0].before_snapshot, drift[0].db_side);
  assertEquals(rows[0].after_snapshot, drift[0].stripe_side);
  assertEquals((rows[0].request_body as Record<string, unknown>).run_id, "run-uuid");
  assertEquals((rows[0].request_body as Record<string, unknown>).window_from, 1000);
  assertEquals((rows[0].request_body as Record<string, unknown>).window_to, 2000);
  assertEquals((rows[0].request_body as Record<string, unknown>).side, "amount_mismatch");
});

Deno.test("buildAlertState fires when summary is material", () => {
  const state = buildAlertState(
    {
      drift: [driftRow()],
      total_stripe_cents: 1000,
      total_db_cents: 0,
      abs_delta_cents: 1000,
      isMaterial: true,
    },
    "run-uuid",
    1000,
    2000,
  );
  assertEquals(state.condition_key, "stripe_drift");
  assertEquals(state.currently_firing, true);
  assertEquals(typeof state.last_fired_at, "string");
  assertEquals(typeof state.last_checked_at, "string");
  const payload = state.last_payload as Record<string, unknown>;
  assertEquals(payload.run_id, "run-uuid");
  assertEquals(payload.abs_delta_cents, 1000);
  assertEquals(payload.drift_count, 1);
  assertEquals(payload.window_from, 1000);
  assertEquals(payload.window_to, 2000);
});

Deno.test("buildAlertState clears firing when not material", () => {
  const state = buildAlertState(
    {
      drift: [],
      total_stripe_cents: 1000,
      total_db_cents: 1000,
      abs_delta_cents: 0,
      isMaterial: false,
    },
    "run-uuid",
    1000,
    2000,
  );
  assertEquals(state.currently_firing, false);
  // last_fired_at preserved as null when not firing this tick — the column
  // captures the most recent fire, so we leave it untouched on the upsert by
  // not setting it (caller-side responsibility). Helper returns null here.
  assertEquals(state.last_fired_at, null);
  assertEquals(typeof state.last_checked_at, "string");
});
