import type { ReactElement } from "react";
import type { HomeSummary } from "@/lib/compare/report";
import { formatPerSkuDelta, formatUnitPrice } from "@/lib/compare/format";

export interface PricingExposureProps {
  home: HomeSummary | undefined;
}

/**
 * PricingExposure: dollar-quantifies the cohort-relative pricing gap
 * per category. For each over-priced category, shows the per-SKU
 * premium and the implied basket gap a price-shopping customer feels
 * when comparing your menu to a competitor's.
 *
 * Iteration 46 (#46 follow-on): translates the abstract "price index
 * 123" into "shoppers see $10.00 more per gram on flower" - a number
 * the operator's CFO actually cares about.
 *
 * PR 5.3 (#208): the "every line" framing implied the gap landed on
 * the whole basket. In practice this panel often surfaces 2 categories
 * that together represent under 1% of the menu, so the copy and the
 * per-category share-of-menu footnote tell the operator how
 * concentrated the exposure actually is.
 */
export function PricingExposure({
  home,
}: PricingExposureProps): ReactElement | null {
  const priceIndex = home?.price_index ?? {};
  const categoryBreakdown = home?.category_breakdown ?? {};
  // Total menu SKU count - used to express each flagged category as a
  // share of the menu. Falls back to home_summary.product_count, then
  // to the sum of per-category counts, so legacy payloads without
  // either field render with a 0% share footnote rather than crash.
  const breakdownTotal = Object.values(categoryBreakdown).reduce(
    (acc, stats) => acc + (stats?.count ?? 0),
    0,
  );
  const totalSkus =
    typeof home?.product_count === "number" && home.product_count > 0
      ? home.product_count
      : breakdownTotal;
  const categories = Object.entries(priceIndex)
    .map(([cat, entry]) => {
      const homeAvg = entry?.home_avg_cents ?? 0;
      const cohortAvg = entry?.cohort_avg_cents ?? 0;
      if (!cohortAvg || homeAvg <= cohortAvg) return null;
      const deltaCents = homeAvg - cohortAvg;
      const deltaPct = entry?.index ? entry.index - 100 : 0;
      const catSkus = categoryBreakdown[cat]?.count ?? 0;
      const sharePct = totalSkus > 0 ? (catSkus / totalSkus) * 100 : 0;
      return {
        category: cat,
        deltaDollars: deltaCents / 100,
        deltaPct,
        catSkus,
        sharePct,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.deltaDollars - a.deltaDollars);
  if (categories.length === 0) return null;

  const affectedSkus = categories.reduce((acc, c) => acc + c.catSkus, 0);
  const affectedSharePct =
    totalSkus > 0 ? (affectedSkus / totalSkus) * 100 : 0;
  const totalGap = categories.reduce((acc, c) => acc + c.deltaDollars, 0);
  const avgPerSku = totalGap / categories.length;

  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="pricing-exposure"
      aria-label="Pricing exposure"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          Price gap concentration
        </h3>
        <p className="text-xs leading-5 text-text-secondary">
          Categories where your menu prices materially above the cohort
          median. Premium operators leave these as-is; value-positioned
          operators verify intent before letting them ride.
        </p>
      </header>
      <ul className="flex flex-col gap-2">
        {categories.map((c) => (
          <li
            key={c.category}
            className="flex flex-col gap-1 rounded-[var(--radius-input)] border border-border px-3 py-2"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium leading-6 text-text-primary capitalize">
                {c.category}
              </span>
              <div className="flex items-center gap-3 text-xs leading-5 tabular-nums text-text-secondary">
                <span>
                  <strong className="text-text-primary">
                    {formatPerSkuDelta(c.deltaDollars)}
                  </strong>
                </span>
                <span className="rounded-[var(--radius-pill)] bg-bg-base px-2 py-0.5">
                  {c.deltaPct > 0 ? "+" : ""}
                  {Math.round(c.deltaPct)}%
                </span>
              </div>
            </div>
            {totalSkus > 0 ? (
              <span
                className="text-[11px] leading-4 text-text-muted tabular-nums"
                data-testid={`pricing-exposure-share-${c.category}`}
              >
                {c.catSkus.toLocaleString()} SKUs - {c.sharePct.toFixed(1)}% of menu
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-xs leading-5 text-text-secondary">
        Average premium across affected categories:{" "}
        <strong className="text-text-primary tabular-nums">
          {formatUnitPrice(avgPerSku)}
        </strong>{" "}
        more per SKU than nearby competitors.{" "}
        {totalSkus > 0 ? (
          <span data-testid="pricing-exposure-scope">
            Affects{" "}
            <strong className="text-text-primary tabular-nums">
              {affectedSkus.toLocaleString()}
            </strong>{" "}
            of{" "}
            <strong className="text-text-primary tabular-nums">
              {totalSkus.toLocaleString()}
            </strong>{" "}
            SKUs ({affectedSharePct.toFixed(1)}% of menu) - a
            price-comparing shopper feels it only when they land on
            these categories.
          </span>
        ) : (
          <span>
            A price-comparing shopper feels it only when they land on
            these categories.
          </span>
        )}
      </p>
    </section>
  );
}
