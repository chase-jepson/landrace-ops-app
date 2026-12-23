// Stripe Balance Transactions API client (D-07).
// Single endpoint covers charges, refunds, disputes, fees, and payouts in one
// paginated list — matches Stripe's own recommendation for reconciliation.
// Docs: https://docs.stripe.com/api/balance_transactions/list

export interface BalanceTxn {
  id: string;
  amount: number; // cents; can be negative (refunds, fees)
  fee: number;
  net: number;
  currency: string;
  type: string; // 'charge' | 'refund' | 'adjustment' | 'payout' | ...
  source: string | null; // 'ch_xxx' | 're_xxx' | ...
  created: number; // unix seconds
  status: string;
  reporting_category: string | null;
}

interface ListResp {
  object: "list";
  has_more: boolean;
  data: BalanceTxn[];
}

const STRIPE_API_VERSION = "2025-08-27.basil";
const HARD_PAGE_CAP = 200; // 200 pages * 100 per page = 20k rows / invocation

/**
 * Paginate Stripe Balance Transactions within [from, to] inclusive (unix seconds).
 *
 * Pagination uses `starting_after` keyset cursors per Stripe's recommendation;
 * loop terminates when `has_more` is false or page count hits HARD_PAGE_CAP.
 *
 * Throws on any non-2xx response so the caller's pg_cron run history surfaces
 * the failure (T-32-12-04 dual observability).
 */
export async function listBalanceTransactions(
  opts: { from: number; to: number; apiKey: string; pageSize?: number },
): Promise<BalanceTxn[]> {
  const pageSize = opts.pageSize ?? 100;
  const out: BalanceTxn[] = [];
  let starting_after: string | null = null;

  for (let page = 0; page < HARD_PAGE_CAP; page++) {
    const params = new URLSearchParams({
      "created[gte]": String(opts.from),
      "created[lte]": String(opts.to),
      limit: String(pageSize),
    });
    if (starting_after) params.set("starting_after", starting_after);

    const res = await fetch(
      `https://api.stripe.com/v1/balance_transactions?${params}`,
      {
        headers: {
          Authorization: `Bearer ${opts.apiKey}`,
          "Stripe-Version": STRIPE_API_VERSION,
        },
      },
    );
    if (!res.ok) {
      const body = await res.text();
      // T-32-12-01: never include the bearer header in this error string.
      throw new Error(
        `Stripe /v1/balance_transactions ${res.status}: ${body}`,
      );
    }
    const json = (await res.json()) as ListResp;
    out.push(...json.data);
    if (!json.has_more || json.data.length === 0) break;
    starting_after = json.data[json.data.length - 1].id;
  }
  return out;
}
