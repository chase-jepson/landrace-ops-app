import type { ReactElement } from "react";

export interface MethodologyProps {
  rubricVersion?: string;
  cohortSize?: number;
  cohortFreshness?: {
    oldest_read_at?: string;
    newest_read_at?: string;
  };
  homeProductCount?: number;
}

/**
 * Methodology: a small "how we calculated this" panel rendered at the
 * bottom of the report. Names the 8 scoring dimensions, the cohort
 * selection rule, and the data freshness window so the operator can
 * trust the numbers.
 *
 * Iteration 44: makes the report feel rigorous - consultant-grade
 * deliverables always disclose their methodology so the buyer can
 * defend the recommendations to their team.
 */
export function Methodology({
  cohortSize,
  cohortFreshness,
  homeProductCount,
}: MethodologyProps): ReactElement {
  const newest = cohortFreshness?.newest_read_at
    ? new Date(cohortFreshness.newest_read_at).toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : null;
  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="methodology"
      aria-label="Methodology"
    >
      <header>
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          How we calculated this
        </h3>
      </header>
      <dl className="grid grid-cols-1 gap-3 text-xs leading-5 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <dt className="text-text-secondary uppercase tracking-wide">
            Scoring dimensions
          </dt>
          <dd className="text-text-primary">
            8 dimensions: metadata completeness, content quality, pricing
            competitiveness, polish &amp; hygiene, catalog breadth, menu sync
            hygiene, merchandising, disclosure hygiene. Each is scored on a
            0-100 scale relative to the cohort. The overall score is a
            weighted average of the 8 scores.
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-text-secondary uppercase tracking-wide">
            Cohort selection
          </dt>
          <dd className="text-text-primary">
            {cohortSize ?? "?"} closest dispensaries carrying at least 50
            published SKUs. Stores with thinner menus get replaced with the
            next-closest viable competitor automatically.
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-text-secondary uppercase tracking-wide">
            Pricing benchmarks
          </dt>
          <dd className="text-text-primary">
            Per-category median price per store, then median across stores
            (median-of-medians). One method everywhere the report says
            &quot;X% above cohort&quot;. A 1,500-SKU chain doesn&apos;t drown out a
            50-SKU independent, and a single mispriced SKU can&apos;t skew
            the comparison.
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-text-secondary uppercase tracking-wide">
            Data freshness
          </dt>
          <dd className="text-text-primary">
            {newest
              ? `Cohort menus read on ${newest}.`
              : "Cohort menus are read at the start of each run."}{" "}
            {homeProductCount
              ? `Your menu sample: ${homeProductCount.toLocaleString()} products.`
              : ""}
          </dd>
        </div>
      </dl>
      <p className="text-[11px] leading-4 text-text-secondary">
        Improvement cards estimate ~70% gap closure on each dimension and count
        every dimension the same. Real-world
        recovery varies by category and operator effort. Numbers are guidance,
        not guarantees.
      </p>
    </section>
  );
}
