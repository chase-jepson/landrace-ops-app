import type { ReactElement } from "react";
import type {
  BrandConcentrationRiskBand,
  BrandConcentrationRow,
} from "@/lib/compare/report";

export interface BrandConcentrationViewProps {
  rows: BrandConcentrationRow[];
}

const CATEGORY_LABEL: Record<string, string> = {
  flower: "Flower",
  preroll: "Pre-roll",
  "pre-roll": "Pre-roll",
  vape: "Vape",
  edible: "Edible",
  concentrate: "Concentrate",
  tincture: "Tincture",
  topical: "Topical",
  beverage: "Beverage",
  capsule: "Capsule",
  accessory: "Accessory",
  plant: "Plant",
  other: "Other",
};

function riskBadgeClass(band: BrandConcentrationRiskBand): string {
  switch (band) {
    case "critical":
      return "bg-warn/15 text-warn";
    case "high":
      return "bg-warn-soft text-warn";
    case "watch":
    default:
      return "bg-bg-base text-text-secondary";
  }
}

function riskLabel(band: BrandConcentrationRiskBand): string {
  switch (band) {
    case "critical":
      return "Critical";
    case "high":
      return "High";
    case "watch":
    default:
      return "Watch";
  }
}

/**
 * BrandConcentrationView (PR 5.3, #218): per-(category, brand) SKU
 * concentration risk. Surfaces brands that own >= 25% of a category so
 * the operator sees vendor-dependence the absolute top-brands view
 * misses.
 *
 * Renders an empty-state message when no concentration crosses the 25%
 * floor so the section still explains the idea even on a
 * diversified shelf.
 */
export function BrandConcentrationView({
  rows,
}: BrandConcentrationViewProps): ReactElement {
  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="brand-concentration"
      aria-label="Brand concentration risk"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          Brand concentration risk
        </h3>
        <p className="text-xs leading-5 text-text-secondary">
          Categories where one brand owns 25% or more of your SKUs.
          As a rule of thumb, 25-35% is worth tracking, 35-50%
          is a vendor-diversification conversation, 50%+ is single-point
          balance-sheet risk.
        </p>
      </header>
      {rows.length === 0 ? (
        <p
          className="text-sm leading-6 text-text-secondary"
          data-testid="brand-concentration-empty"
        >
          No single-brand concentration above 25% in any category.
          Healthy diversification.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm leading-5">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-text-secondary">
                <th scope="col" className="pb-2 pr-3 font-medium">Category</th>
                <th scope="col" className="pb-2 pr-3 font-medium">Brand</th>
                <th scope="col" className="pb-2 pr-3 text-right font-medium">SKUs</th>
                <th scope="col" className="pb-2 pr-3 text-right font-medium">Share</th>
                <th scope="col" className="pb-2 font-medium">Risk</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={`${r.category}-${r.brand}`}
                  className="border-t border-border"
                >
                  <td className="py-2 pr-3 text-text-primary">
                    {CATEGORY_LABEL[r.category] ?? r.category}
                  </td>
                  <td className="py-2 pr-3 text-text-primary">{r.brand}</td>
                  <td className="py-2 pr-3 text-right text-text-secondary tabular-nums">
                    {r.sku_count}/{r.category_sku_count}
                  </td>
                  <td className="py-2 pr-3 text-right text-text-primary tabular-nums">
                    {r.share_pct.toFixed(1)}%
                  </td>
                  <td className="py-2">
                    <span
                      className={`inline-block rounded-[var(--radius-pill)] px-2 py-0.5 text-xs leading-5 ${riskBadgeClass(r.risk_band)}`}
                    >
                      {riskLabel(r.risk_band)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
