// Deno unit tests for the admin-alerts condition evaluators.
//
// Run from the repo root:
//   deno test --allow-env --config supabase/functions/admin-alerts/deno.json \
//     supabase/functions/admin-alerts/tests/conditions_test.ts
//
// The fake DB below mocks the minimal subset of the Supabase JS client
// surface that the evaluators touch (.from(t).select().like/eq/gte/order/limit
// chain). It is intentionally tiny — these tests assert that the
// firing decision and shape match expectations given canned rows, NOT that the
// real Supabase client behaves correctly.

import { assertEquals } from "std/assert";
import {
  evalErrorRate5xx,
  evalPaidRunFailed,
  evalStripeDisputeCreated,
} from "../conditions.ts";

type Rows = Record<string, unknown>[];

// deno-lint-ignore no-explicit-any
function fakeDb(fixtures: Record<string, Rows>): any {
  return {
    from(table: string) {
      const rows: Rows = fixtures[table] ?? [];
      const chain = {
        _rows: rows,
        select() {
          return chain;
        },
        like() {
          return chain;
        },
        eq() {
          return chain;
        },
        gte() {
          return chain;
        },
        order() {
          return chain;
        },
        limit(n: number) {
          return Promise.resolve({ data: chain._rows.slice(0, n), error: null });
        },
      };
      return chain;
    },
  };
}

Deno.test("evalErrorRate5xx fires when latest bucket >= threshold", async () => {
  const db = fakeDb({
    metrics_hourly: [
      { metric: "errors_count_error", hour_bucket: "2026-04-20T12:00:00Z", value: 7 },
    ],
  });
  const r = await evalErrorRate5xx(db);
  assertEquals(r.firing, true);
  assertEquals(typeof r.context, "object");
});

Deno.test("evalErrorRate5xx does not fire when latest bucket < threshold", async () => {
  const db = fakeDb({
    metrics_hourly: [
      { metric: "errors_count_error", hour_bucket: "2026-04-20T12:00:00Z", value: 2 },
    ],
  });
  const r = await evalErrorRate5xx(db);
  assertEquals(r.firing, false);
});

Deno.test("evalStripeDisputeCreated fires when >= 1 refund in window", async () => {
  const db = fakeDb({
    payments: [
      {
        id: "p1",
        external_charge_id: "ch_1",
        amount_cents: 9900,
        refund_reason: "requested_by_customer",
        status: "refunded",
        updated_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
      },
    ],
  });
  const r = await evalStripeDisputeCreated(db);
  assertEquals(r.firing, true);
});

Deno.test("evalStripeDisputeCreated does not fire when no refunds", async () => {
  const db = fakeDb({ payments: [] });
  const r = await evalStripeDisputeCreated(db);
  assertEquals(r.firing, false);
});

Deno.test("evalPaidRunFailed fires when >= 1 failed paid run in window", async () => {
  const db = fakeDb({
    comparison_runs: [
      {
        id: "r1",
        user_id: "u1",
        home_dispensary_id: "d1",
        status: "failed",
        tier: "paid",
        completed_at: "2026-04-20T12:05:00Z",
      },
    ],
  });
  const r = await evalPaidRunFailed(db);
  assertEquals(r.firing, true);
});

Deno.test("evalPaidRunFailed does not fire when no failed runs", async () => {
  const db = fakeDb({ comparison_runs: [] });
  const r = await evalPaidRunFailed(db);
  assertEquals(r.firing, false);
});

Deno.test("each evaluator returns { firing, context } shape", async () => {
  const db = fakeDb({
    metrics_hourly: [
      { metric: "errors_count_error", hour_bucket: "2026-04-20T12:00:00Z", value: 0 },
    ],
  });
  const r = await evalErrorRate5xx(db);
  assertEquals(typeof r.firing, "boolean");
  assertEquals(typeof r.context, "object");
});
