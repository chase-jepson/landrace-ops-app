import type { ReactElement } from "react";

export interface BrandAttributionCaveatProps {
  /**
   * Brand-attribution coverage from the home menu (percent of SKUs with a
   * non-empty brand). When <60% the caveat renders; >=60% the component
   * returns null so callers can drop it in unconditionally.
   */
  attributionPct: number | null | undefined;
  totalProducts: number | null | undefined;
  attributedCount: number | null | undefined;
}

const _LOW_CONFIDENCE_THRESHOLD_PCT = 60;

/**
 * BrandAttributionCaveat (issue #301): one-line caveat rendered above
 * every brand-derived panel (top_brands, exclusive_brands,
 * brand_concentration) when fewer than 60% of SKUs carry a brand.
 *
 * A "TOP BRAND" headline looks reliable even when most of the menu has no
 * brand. The
 * caveat surfaces the unattributed-SKU count so the operator knows
 * the panel is a partial picture awaiting catalog cleanup.
 *
 * Returns null when attribution is >=60% or when the numbers aren't
 * present on the payload (legacy reports predating the field).
 */
export function BrandAttributionCaveat({
  attributionPct,
  totalProducts,
  attributedCount,
}: BrandAttributionCaveatProps): ReactElement | null {
  if (
    typeof attributionPct !== "number" ||
    typeof totalProducts !== "number" ||
    typeof attributedCount !== "number"
  ) {
    return null;
  }
  if (attributionPct >= _LOW_CONFIDENCE_THRESHOLD_PCT) return null;
  const unattributed = Math.max(0, totalProducts - attributedCount);
  return (
    <p
      className="rounded-[var(--radius-pill)] border border-warn-soft bg-warn-soft/40 px-3 py-2 text-xs leading-5 text-text-secondary"
      data-testid="brand-attribution-caveat"
    >
      <span className="font-medium text-text-primary">Low-confidence: </span>
      Based on {attributedCount} of {totalProducts} SKUs with brand
      attribution ({Math.round(attributionPct)}%). Full picture awaits
      cleanup of {unattributed} unattributed SKU
      {unattributed === 1 ? "" : "s"}.
    </p>
  );
}
