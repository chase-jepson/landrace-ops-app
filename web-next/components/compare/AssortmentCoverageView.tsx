import type { ReactElement } from "react";
import type { AssortmentRow } from "@/lib/compare/report";

export interface AssortmentCoverageViewProps {
  rows: AssortmentRow[];
}

const TIER_ORDER: Array<"good" | "better" | "best"> = ["good", "better", "best"];
const TIER_LABEL: Record<"good" | "better" | "best", string> = {
  good: "Good",
  better: "Better",
  best: "Best",
};

/**
 * AssortmentCoverageView (issue #132). Heatmap-style table showing
 * Good / Better / Best slot coverage per category. Each cell shows your
 * SKU count + the cohort SKU count, with the cohort threshold band
 * surfaced underneath. Missing tiers are flagged with an alert dot so
 * operators can spot the assortment gap at a glance.
 *
 * Categories with too few SKUs (< MIN_BUCKET_SAMPLES backend) render
 * as "More cohort data needed" rather than a dishonest band.
 */
export function AssortmentCoverageView({
  rows,
}: AssortmentCoverageViewProps): ReactElement {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        Assortment analysis runs on fresh runs only. Re-run the scan to populate this tab.
      </p>
    );
  }
  return (
    <section
      className="flex flex-col gap-4"
      data-testid="assortment-coverage"
      aria-label="Assortment coverage"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          Good / Better / Best assortment coverage
        </h3>
        <p className="text-xs leading-5 text-text-secondary">
          Per category, prices from your menu and the cohort are clustered
          into three tiers. We flag tiers where your menu has zero SKUs.
          Thresholds are normalized per category (flower in $/g, edibles in
          $/mg THC, etc.) so different package sizes compare apples to
          apples.
        </p>
      </header>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-secondary">
              <th className="px-3 py-2">Category</th>
              <th className="px-3 py-2">Unit</th>
              <th className="px-3 py-2 text-center">Good</th>
              <th className="px-3 py-2 text-center">Better</th>
              <th className="px-3 py-2 text-center">Best</th>
              <th className="px-3 py-2">Gap</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <AssortmentTableRow key={row.category} row={row} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AssortmentTableRow({ row }: { row: AssortmentRow }): ReactElement {
  if (!row.sufficient_sample) {
    return (
      <tr className="border-t border-border">
        <td className="px-3 py-2 text-text-primary capitalize">{row.category}</td>
        <td className="px-3 py-2 text-text-secondary">{row.unit_label}</td>
        <td className="px-3 py-2 text-center text-text-secondary" colSpan={4}>
          More cohort data needed (only {row.sample_size} SKUs).
        </td>
      </tr>
    );
  }
  const thresholds = row.thresholds!;
  return (
    <tr className="border-t border-border">
      <td className="px-3 py-2 text-text-primary capitalize">{row.category}</td>
      <td className="px-3 py-2 text-text-secondary">{row.unit_label}</td>
      {TIER_ORDER.map((tier) => {
        // Good = ≤ good_max, Better = good_max .. better_max, Best = ≥ better_max
        const thresholdLow =
          tier === "good" ? null : tier === "better" ? thresholds.good_max : thresholds.better_max;
        const thresholdHigh =
          tier === "best" ? null : tier === "good" ? thresholds.good_max : thresholds.better_max;
        return (
          <TierCell
            key={tier}
            tier={tier}
            row={row}
            thresholdLow={thresholdLow}
            thresholdHigh={thresholdHigh}
          />
        );
      })}
      <td className="px-3 py-2 text-text-secondary">
        {row.missing_tiers.length === 0 ? (
          <span className="rounded-[var(--radius-pill)] bg-mint-soft px-2 py-0.5 text-xs text-mint">
            Full coverage
          </span>
        ) : (
          <span className="text-text-primary">
            Missing {row.missing_tiers.map((t) => TIER_LABEL[t]).join(", ")}
          </span>
        )}
      </td>
    </tr>
  );
}

function TierCell({
  tier,
  row,
  thresholdLow,
  thresholdHigh,
}: {
  tier: "good" | "better" | "best";
  row: AssortmentRow;
  thresholdLow: number | null;
  thresholdHigh: number | null;
}): ReactElement {
  const yourCount = row.home_counts[tier];
  const theirCount = row.cohort_counts[tier];
  const missing = yourCount === 0;
  const cellTone = missing
    ? "bg-bg-elevated text-text-secondary"
    : "bg-mint-soft text-text-primary";
  const band = formatBand(thresholdLow, thresholdHigh, row.unit_label);
  return (
    <td className={`px-3 py-2 text-center ${cellTone}`}>
      <div className="flex flex-col items-center gap-0.5">
        <span className={missing ? "text-text-secondary" : "text-mint font-medium"}>
          {yourCount} you / {theirCount} cohort
        </span>
        {band ? (
          <span className="text-xs text-text-secondary">{band}</span>
        ) : null}
      </div>
    </td>
  );
}

function formatBand(
  low: number | null,
  high: number | null,
  unitLabel: string,
): string | null {
  if (low === null && high !== null) {
    return `${unitLabel.replace("$", "≤ $")}${high.toFixed(2)}`;
  }
  if (low !== null && high === null) {
    return `${unitLabel.replace("$", "≥ $")}${low.toFixed(2)}`;
  }
  if (low !== null && high !== null) {
    return `${unitLabel} $${low.toFixed(2)}-$${high.toFixed(2)}`;
  }
  return null;
}
