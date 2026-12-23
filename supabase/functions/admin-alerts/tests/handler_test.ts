// Handler dedup tests — exercise the runAlerts() core (deps injected) so we
// can assert state-transition + cooldown rules without spinning up a real
// Edge Function or hitting Resend.
//
// Run from the repo root:
//   deno test --allow-env --config supabase/functions/admin-alerts/deno.json \
//     supabase/functions/admin-alerts/tests/handler_test.ts

import { assertEquals } from "std/assert";
import { COOLDOWN_MS, runAlerts } from "../handler.ts";
import type { ConditionKey, ConditionResult } from "../conditions.ts";

interface FakeStateRow {
  condition_key: string;
  currently_firing: boolean;
  last_fired_at: string | null;
  last_payload: Record<string, unknown>;
  updated_at: string;
}

interface SentEmail {
  conditionKey: string;
  context: Record<string, unknown>;
}

function makeFakeDb(initial: FakeStateRow[]) {
  const state = new Map<string, FakeStateRow>(
    initial.map((r) => [r.condition_key, { ...r }]),
  );
  const upserts: FakeStateRow[] = [];
  // deno-lint-ignore no-explicit-any
  const db: any = {
    from(table: string) {
      if (table !== "alert_conditions_state") {
        throw new Error(`unexpected table ${table}`);
      }
      // deno-lint-ignore no-explicit-any
      const chain: any = {
        _filterKey: null as string | null,
        select() {
          return chain;
        },
        eq(_col: string, val: string) {
          chain._filterKey = val;
          return chain;
        },
        single() {
          const k = chain._filterKey;
          const row = k ? state.get(k) : undefined;
          return Promise.resolve({ data: row ?? null, error: null });
        },
        upsert(row: FakeStateRow) {
          upserts.push(row);
          state.set(row.condition_key, { ...row });
          return Promise.resolve({ data: null, error: null });
        },
      };
      return chain;
    },
  };
  return { db, state, upserts };
}

function makeEvaluators(
  results: Record<string, ConditionResult>,
): Record<ConditionKey, (db: unknown) => Promise<ConditionResult>> {
  const fn = (key: string) => () =>
    Promise.resolve(results[key] ?? { firing: false, context: {} });
  return {
    stripe_dispute_created: fn("stripe_dispute_created"),
    paid_run_failed: fn("paid_run_failed"),
    api_5xx_rate_high: fn("api_5xx_rate_high"),
  };
}

function makeSink() {
  const sent: SentEmail[] = [];
  const send = (e: SentEmail) => {
    sent.push(e);
    return Promise.resolve({ id: `msg_${sent.length}` });
  };
  return { send, sent };
}

Deno.test("fires email when condition transitions false -> true", async () => {
  const { db, upserts } = makeFakeDb([
    {
      condition_key: "stripe_dispute_created",
      currently_firing: false,
      last_fired_at: null,
      last_payload: {},
      updated_at: new Date(0).toISOString(),
    },
  ]);
  const sink = makeSink();
  const evaluators = makeEvaluators({
    stripe_dispute_created: { firing: true, context: { count: 1 } },
  });

  const out = await runAlerts(db, evaluators, sink.send);
  const result = out.results.stripe_dispute_created as { firing: boolean; sent: boolean };
  assertEquals(result.sent, true);
  assertEquals(result.firing, true);
  assertEquals(sink.sent.length, 1);
  assertEquals(sink.sent[0].conditionKey, "stripe_dispute_created");
  // upsert flips currently_firing to true
  const upsertedKey = upserts.find((u) => u.condition_key === "stripe_dispute_created")!;
  assertEquals(upsertedKey.currently_firing, true);
  assertEquals(typeof upsertedKey.last_fired_at, "string");
});

Deno.test("does NOT re-fire email when already firing within cooldown", async () => {
  const recent = new Date(Date.now() - 60 * 1000).toISOString(); // 1 min ago
  const { db } = makeFakeDb([
    {
      condition_key: "stripe_dispute_created",
      currently_firing: true,
      last_fired_at: recent,
      last_payload: {},
      updated_at: recent,
    },
  ]);
  const sink = makeSink();
  const evaluators = makeEvaluators({
    stripe_dispute_created: { firing: true, context: { count: 1 } },
  });

  const out = await runAlerts(db, evaluators, sink.send);
  const result = out.results.stripe_dispute_created as { sent: boolean };
  assertEquals(result.sent, false);
  assertEquals(sink.sent.length, 0);
});

Deno.test("re-fires email when sustained firing crosses cooldown window", async () => {
  const stale = new Date(Date.now() - (COOLDOWN_MS + 60 * 1000)).toISOString();
  const { db } = makeFakeDb([
    {
      condition_key: "stripe_dispute_created",
      currently_firing: true,
      last_fired_at: stale,
      last_payload: {},
      updated_at: stale,
    },
  ]);
  const sink = makeSink();
  const evaluators = makeEvaluators({
    stripe_dispute_created: { firing: true, context: { count: 2 } },
  });

  const out = await runAlerts(db, evaluators, sink.send);
  const result = out.results.stripe_dispute_created as { sent: boolean };
  assertEquals(result.sent, true);
  assertEquals(sink.sent.length, 1);
});

Deno.test("flips currently_firing to false (no email) when condition clears", async () => {
  const { db, upserts } = makeFakeDb([
    {
      condition_key: "paid_run_failed",
      currently_firing: true,
      last_fired_at: new Date(Date.now() - 30 * 1000).toISOString(),
      last_payload: { count: 1 },
      updated_at: new Date(Date.now() - 30 * 1000).toISOString(),
    },
  ]);
  const sink = makeSink();
  const evaluators = makeEvaluators({
    paid_run_failed: { firing: false, context: {} },
  });

  const out = await runAlerts(db, evaluators, sink.send);
  const r = out.results.paid_run_failed as { firing: boolean; sent: boolean };
  assertEquals(r.firing, false);
  assertEquals(r.sent, false);
  assertEquals(sink.sent.length, 0);
  const upsertedKey = upserts.find((u) => u.condition_key === "paid_run_failed")!;
  assertEquals(upsertedKey.currently_firing, false);
});

Deno.test("evaluates all 3 conditions and returns counts", async () => {
  const { db } = makeFakeDb([]);
  const sink = makeSink();
  const evaluators = makeEvaluators({
    stripe_dispute_created: { firing: true, context: {} },
    paid_run_failed: { firing: false, context: {} },
    api_5xx_rate_high: { firing: true, context: {} },
  });

  const out = await runAlerts(db, evaluators, sink.send);
  assertEquals(out.evaluated, 3);
  assertEquals(out.fired, 2); // 2 transitioned false -> true
});

Deno.test("isolates failures: one condition error does not block others", async () => {
  const { db } = makeFakeDb([]);
  const sink = makeSink();
  const evaluators: Record<ConditionKey, (db: unknown) => Promise<ConditionResult>> = {
    stripe_dispute_created: () => {
      throw new Error("boom");
    },
    paid_run_failed: () => Promise.resolve({ firing: true, context: {} }),
    api_5xx_rate_high: () => Promise.resolve({ firing: false, context: {} }),
  };

  const out = await runAlerts(db, evaluators, sink.send);
  assertEquals(out.evaluated, 3);
  assertEquals(out.fired, 1);
  // describeError() (33-13b) returns a structured object so admins can see
  // PostgrestError code/details/hint, not just "[object Object]".
  const errored = out.results.stripe_dispute_created as {
    error?: { message: string; code?: string; details?: string; hint?: string };
  };
  assertEquals(typeof errored.error, "object");
  assertEquals(errored.error?.message, "boom");
});
