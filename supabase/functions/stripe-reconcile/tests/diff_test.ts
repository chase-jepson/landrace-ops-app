import { assertEquals } from "std/assert";
import { diffTransactions } from "../diff.ts";
import type { BalanceTxn } from "../balance_transactions.ts";

const txn = (over: Partial<BalanceTxn>): BalanceTxn => ({
  id: "txn_1",
  amount: 1000,
  fee: 30,
  net: 970,
  currency: "usd",
  type: "charge",
  source: "ch_1",
  created: 1700000000,
  status: "available",
  reporting_category: "charge",
  ...over,
});

Deno.test("identical lists produce empty drift", () => {
  const s = diffTransactions(
    [txn({})],
    [{ id: "p1", stripe_charge_id: "ch_1", amount_cents: 1000, event_type: "charge.succeeded" }],
  );
  assertEquals(s.drift.length, 0);
  assertEquals(s.isMaterial, false);
  assertEquals(s.abs_delta_cents, 0);
});

Deno.test("stripe_only drift when db row missing", () => {
  const s = diffTransactions([txn({})], []);
  assertEquals(s.drift.length, 1);
  assertEquals(s.drift[0].side, "stripe_only");
  assertEquals(s.drift[0].abs_cents_delta, 1000);
  assertEquals(s.drift[0].stripe_id, "txn_1");
  assertEquals(s.drift[0].db_id, null);
  assertEquals(s.isMaterial, true); // 1000 >= 500
});

Deno.test("db_only drift when stripe txn missing", () => {
  const s = diffTransactions(
    [],
    [{ id: "p1", stripe_charge_id: "ch_1", amount_cents: 2000, event_type: "charge.succeeded" }],
  );
  assertEquals(s.drift.length, 1);
  assertEquals(s.drift[0].side, "db_only");
  assertEquals(s.drift[0].abs_cents_delta, 2000);
  assertEquals(s.drift[0].stripe_id, null);
  assertEquals(s.drift[0].db_id, "p1");
});

Deno.test("amount_mismatch drift when amounts diverge", () => {
  const s = diffTransactions(
    [txn({ amount: 1000 })],
    [{ id: "p1", stripe_charge_id: "ch_1", amount_cents: 900, event_type: "charge.succeeded" }],
  );
  assertEquals(s.drift.length, 1);
  assertEquals(s.drift[0].side, "amount_mismatch");
  assertEquals(s.drift[0].abs_cents_delta, 100);
  assertEquals(s.isMaterial, false); // 100 < 500
});

Deno.test("isMaterial triggers at exactly 500 cents", () => {
  const s = diffTransactions(
    [txn({ amount: 1000 })],
    [{ id: "p1", stripe_charge_id: "ch_1", amount_cents: 500, event_type: "charge.succeeded" }],
  );
  assertEquals(s.abs_delta_cents, 500);
  assertEquals(s.isMaterial, true);
});

Deno.test("totals sum across all rows and material flag uses abs delta", () => {
  const s = diffTransactions(
    [txn({ id: "txn_a", source: "ch_a", amount: 2000 }), txn({ id: "txn_b", source: "ch_b", amount: 3000 })],
    [
      { id: "p1", stripe_charge_id: "ch_a", amount_cents: 2000, event_type: "charge.succeeded" },
      { id: "p2", stripe_charge_id: "ch_b", amount_cents: 3000, event_type: "charge.succeeded" },
    ],
  );
  assertEquals(s.drift.length, 0);
  assertEquals(s.total_stripe_cents, 5000);
  assertEquals(s.total_db_cents, 5000);
  assertEquals(s.abs_delta_cents, 0);
  assertEquals(s.isMaterial, false);
});

Deno.test("falls back to txn id when source is null", () => {
  const s = diffTransactions(
    [txn({ id: "txn_payout", source: null, amount: 100 })],
    [{ id: "txn_payout", stripe_charge_id: null, amount_cents: 100, event_type: "payout" }],
  );
  assertEquals(s.drift.length, 0);
});
