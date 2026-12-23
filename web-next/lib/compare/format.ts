/**
 * Shared currency / number formatting for the market-scan report.
 *
 * Issue #80: per-cell formatting was inconsistent across the report —
 * some places showed "+$9.49 / SKU", others showed "$54.14" or
 * "$40" with no decimals. This module is the single source of truth.
 *
 * Rules:
 * - Unit prices (per-SKU, per-product): always 2 decimals -> "$54.14"
 * - Aggregates >= $100: no decimals -> "$1,247"
 * - Aggregates < $100 in tables: 2 decimals (consistency with unit price)
 * - Per-SKU deltas: signed, 2 decimals, with " / SKU" suffix
 *
 * The helpers accept either dollars (number) or cents (integer).
 */

const CENTS_PER_DOLLAR = 100;
const AGGREGATE_THRESHOLD_DOLLARS = 100;

function dollarsFromCents(cents: number): number {
  return cents / CENTS_PER_DOLLAR;
}

export function formatUnitPrice(dollars: number): string {
  return `$${dollars.toFixed(2)}`;
}

export function formatUnitPriceFromCents(cents: number): string {
  return formatUnitPrice(dollarsFromCents(cents));
}

/**
 * Aggregate currency: drop decimals once we cross $100, otherwise keep
 * 2 decimals so a $9.49 aggregate doesn't render as "$9".
 */
export function formatAggregate(dollars: number): string {
  if (Math.abs(dollars) >= AGGREGATE_THRESHOLD_DOLLARS) {
    return `$${Math.round(dollars).toLocaleString("en-US")}`;
  }
  return `$${dollars.toFixed(2)}`;
}

export function formatAggregateFromCents(cents: number): string {
  return formatAggregate(dollarsFromCents(cents));
}

/**
 * Signed per-SKU delta: "+$9.49 / SKU" or "-$2.10 / SKU". Always
 * 2 decimals so neighboring rows align on the decimal point.
 */
export function formatPerSkuDelta(dollars: number): string {
  const sign = dollars >= 0 ? "+" : "-";
  return `${sign}$${Math.abs(dollars).toFixed(2)} / SKU`;
}
