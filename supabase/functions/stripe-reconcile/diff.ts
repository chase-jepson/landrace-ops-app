// Pure diff between Stripe Balance Transactions and the local stripe_payments
// snapshot. Kept import-free of Supabase or Stripe SDKs so it can be unit tested
// without any network or DB.

import type { BalanceTxn } from "./balance_transactions.ts";

export interface DbPaymentRow {
  id: string;
  stripe_charge_id: string | null;
  amount_cents: number;
  event_type: string;
}

export type DriftSide = "stripe_only" | "db_only" | "amount_mismatch";

export interface DriftRow {
  side: DriftSide;
  stripe_id: string | null;
  db_id: string | null;
  abs_cents_delta: number;
  stripe_side: BalanceTxn | null;
  db_side: DbPaymentRow | null;
}

export interface DiffSummary {
  drift: DriftRow[];
  total_stripe_cents: number;
  total_db_cents: number;
  abs_delta_cents: number;
  isMaterial: boolean;
}

// Material threshold: $5.00. Below this we still log every individual drift row
// to admin_audit_log, but we do NOT flip alert_conditions_state.stripe_drift on,
// so 33-11's admin-alerts function does not page the admin for cents-level noise.
const MATERIAL_DELTA_CENTS = 500;

/**
 * Diff Stripe Balance Transactions against the DB snapshot of stripe_payments.
 *
 * Match key: prefer `source` (ch_xxx / re_xxx) on the Stripe side and
 * `stripe_charge_id` on the DB side; fall back to the row id on either side
 * when the canonical key is null (e.g., payout-type transactions).
 */
export function diffTransactions(
  stripe: BalanceTxn[],
  db: DbPaymentRow[],
): DiffSummary {
  const stripeBySource = new Map<string, BalanceTxn>();
  for (const t of stripe) {
    const k = t.source ?? t.id;
    stripeBySource.set(k, t);
  }
  const dbByCharge = new Map<string, DbPaymentRow>();
  for (const r of db) {
    const k = r.stripe_charge_id ?? r.id;
    dbByCharge.set(k, r);
  }

  const drift: DriftRow[] = [];

  for (const [k, t] of stripeBySource) {
    const d = dbByCharge.get(k);
    if (!d) {
      drift.push({
        side: "stripe_only",
        stripe_id: t.id,
        db_id: null,
        abs_cents_delta: Math.abs(t.amount),
        stripe_side: t,
        db_side: null,
      });
      continue;
    }
    if (t.amount !== d.amount_cents) {
      drift.push({
        side: "amount_mismatch",
        stripe_id: t.id,
        db_id: d.id,
        abs_cents_delta: Math.abs(t.amount - d.amount_cents),
        stripe_side: t,
        db_side: d,
      });
    }
  }
  for (const [k, d] of dbByCharge) {
    if (!stripeBySource.has(k)) {
      drift.push({
        side: "db_only",
        stripe_id: null,
        db_id: d.id,
        abs_cents_delta: Math.abs(d.amount_cents),
        stripe_side: null,
        db_side: d,
      });
    }
  }

  const total_stripe_cents = stripe.reduce((s, t) => s + t.amount, 0);
  const total_db_cents = db.reduce((s, r) => s + r.amount_cents, 0);
  const abs_delta_cents = Math.abs(total_stripe_cents - total_db_cents);

  return {
    drift,
    total_stripe_cents,
    total_db_cents,
    abs_delta_cents,
    isMaterial: abs_delta_cents >= MATERIAL_DELTA_CENTS,
  };
}

export const _MATERIAL_DELTA_CENTS = MATERIAL_DELTA_CENTS;
