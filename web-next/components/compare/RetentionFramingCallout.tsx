import type { ReactElement } from "react";

export interface RetentionFramingCalloutProps {
  /** Number of items in the home store's full action plan. */
  actionCount: number;
  /** Suppress the screen-only mint background when rendered for print. */
  forPrint?: boolean;
}

const MIN_ACTIONS_FOR_RETENTION_FRAMING = 3;

/**
 * RetentionFramingCallout (PR 5.3, #227): one-line retention/LTV
 * framing rendered below the action plan top-3 list.
 *
 * The default catalog-quality language reads as comparison-shopper
 * advice ("listings without real product photos get roughly half the
 * click-through"). Retention is the compounding
 * lever - a 5-point catalog-quality lift drives a 3-5% retention lift
 * over 90 days, compounding to 15-20% LTV over 24 months on a
 * daily-consumer cohort.
 *
 * Renders only when the action plan has >= 3 items so the framing
 * never overpowers a thin plan.
 */
export function RetentionFramingCallout({
  actionCount,
  forPrint = false,
}: RetentionFramingCalloutProps): ReactElement | null {
  if (actionCount < MIN_ACTIONS_FOR_RETENTION_FRAMING) {
    return null;
  }
  const className = forPrint
    ? "flex flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4"
    : "flex flex-col gap-2 rounded-[var(--radius-card)] border border-mint-soft bg-bg-elevated p-4";
  return (
    <section
      className={className}
      data-testid="retention-framing-callout"
    >
      <span className="text-xs leading-5 uppercase tracking-wide text-text-secondary">
        Why this matters
      </span>
      <p className="text-sm leading-6 text-text-primary">
        Closing every gap below isn&apos;t just about winning shopper
        comparisons - it&apos;s about building the catalog quality that
        supports repeat-shopper behavior. Working estimate: a 5-point
        catalog-quality lift typically drives a 3-5% retention lift
        over 90 days, compounding to 15-20% LTV over 24 months on a
        daily-consumer cohort.
      </p>
    </section>
  );
}
