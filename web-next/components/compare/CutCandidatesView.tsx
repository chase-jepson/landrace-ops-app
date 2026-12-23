import type { ReactElement } from "react";
import type {
  CutCandidateReason,
  CutCandidateRow,
} from "@/lib/compare/report";

export interface CutCandidatesViewProps {
  rows: CutCandidateRow[];
  summary: string;
}

const REASON_LABEL: Record<CutCandidateReason, string> = {
  indistinguishable_cluster: "Cluster redundancy",
  price_outlier: "Price outlier",
  orphan_brand_tail: "Orphan-brand tail",
};

const REASON_BADGE_CLASS: Record<CutCandidateReason, string> = {
  indistinguishable_cluster: "bg-bg-base text-text-secondary",
  price_outlier: "bg-warn-soft text-warn",
  orphan_brand_tail: "bg-bg-base text-text-secondary",
};

function formatPrice(price: number | null): string {
  if (price == null) return "-";
  return `$${(price / 100).toFixed(2)}`;
}

/**
 * CutCandidatesView (issue #316): SKU-level cut candidates the operator
 * can offset against add-SKU recommendations. Pairs with the brand-
 * pickup / format-coverage / breadth cards so the "fund every add with
 * a cut" rule has concrete cuts named in the same report.
 *
 * Rendered as a single table on the merchandising tab. Empty state
 * surfaces the clean-tail summary so the panel still explains the
 * idea even on a disciplined assortment.
 */
export function CutCandidatesView({
  rows,
  summary,
}: CutCandidatesViewProps): ReactElement {
  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="cut-candidates"
      aria-label="Cut candidates"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          Cut candidates
        </h3>
        <p className="text-xs leading-5 text-text-secondary">
          SKUs you can cut to fund the add-SKU recommendations. Source
          from indistinguishable price clusters, sub-cohort-floor
          outliers, and brands with no depth.
        </p>
      </header>
      <p
        className="text-sm leading-6 text-text-primary"
        data-testid="cut-candidates-summary"
      >
        {summary}
      </p>
      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm leading-5">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-text-secondary">
                <th scope="col" className="pb-2 pr-3 font-medium">
                  SKU
                </th>
                <th scope="col" className="pb-2 pr-3 font-medium">
                  Category
                </th>
                <th scope="col" className="pb-2 pr-3 font-medium">
                  Size
                </th>
                <th
                  scope="col"
                  className="pb-2 pr-3 text-right font-medium"
                >
                  Price
                </th>
                <th scope="col" className="pb-2 pr-3 font-medium">
                  Reason
                </th>
                <th scope="col" className="pb-2 font-medium">
                  Detail
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.product_id}
                  className="border-t border-border align-top"
                >
                  <td className="py-2 pr-3 text-text-primary">
                    <div className="font-medium">{r.name}</div>
                    {r.brand ? (
                      <div className="text-xs leading-5 text-text-secondary">
                        {r.brand}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3 text-text-secondary capitalize">
                    {r.category}
                  </td>
                  <td className="py-2 pr-3 text-text-secondary">
                    {r.size ?? "-"}
                  </td>
                  <td className="py-2 pr-3 text-right text-text-primary tabular-nums">
                    {formatPrice(r.price_cents)}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`inline-block rounded-[var(--radius-pill)] px-2 py-0.5 text-xs leading-5 ${REASON_BADGE_CLASS[r.reason]}`}
                    >
                      {REASON_LABEL[r.reason]}
                    </span>
                  </td>
                  <td className="py-2 text-text-secondary">
                    {r.reason_detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
