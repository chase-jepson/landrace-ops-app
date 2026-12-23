// Standalone single-dimension score card. DimensionSection replaced it in the
// report body (PR 3.1-3.3); retained as a self-contained primitive with its own
// tests. (The free-tier teaser that used to render it was removed 2026-06-17.)
"use client";

import type { ReactElement } from "react";
import { ScoreGauge } from "./ScoreGauge";
import {
  DIMENSION_LABELS,
  formatScore,
  FRESHNESS_UNKNOWN_TEXT,
  isFreshnessUnknown,
  type DimensionKey,
  type DimensionResult,
} from "@/lib/compare/report";

export interface DimensionCardProps {
  dimension: DimensionResult;
}

/**
 * DimensionCard - one of 8 score breakdown cards.
 *
 * Iteration 12: now renders evidence in plain English so the operator
 * can see WHY their score is what it is without parsing raw numbers.
 */
export function DimensionCard({ dimension }: DimensionCardProps): ReactElement {
  const key = (dimension.key ?? dimension.dimension) as
    | DimensionKey
    | undefined;
  const label =
    dimension.label ??
    (key && DIMENSION_LABELS[key as DimensionKey]) ??
    String(dimension.dimension ?? "Dimension");
  const score = dimension.home_score ?? dimension.score ?? 0;
  const cohortMedian = dimension.cohort_median;
  const topPerformer = dimension.top_performer;
  const evidenceLines = explainEvidence(key, dimension.evidence ?? {});
  return (
    <section
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="dimension-card"
      data-dimension-key={key}
    >
      <h3 className="text-base leading-6 font-medium text-text-primary">
        {label}
      </h3>
      <ScoreGauge
        score={score}
        cohortMedian={cohortMedian}
        topPerformerScore={topPerformer?.score}
        size="display"
      />
      {/*
        Issue #338: chassis caveat. When the catalog_breadth dimension
        runs against a brand_house operator, the cohort comparison is
        misleading - the score reflects deliberate narrowness, not a
        gap to close. Surface the banner-narrowed framing here so the
        operator reads the dimension as directional, not a fix target.
      */}
      {dimension.chassis_caveat ? (
        <p
          className="rounded-[var(--radius-input)] bg-mint-soft px-3 py-2 text-xs leading-5 text-mint"
          data-testid="dimension-chassis-caveat"
        >
          {dimension.chassis_caveat.message}
        </p>
      ) : null}
      {evidenceLines.length > 0 ? (
        <ul className="flex flex-col gap-1 text-xs leading-5 text-text-secondary">
          {evidenceLines.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      ) : null}
      {key ? (
        <p className="text-xs leading-5 text-text-secondary">
          {isFreshnessUnknown(dimension)
            ? FRESHNESS_UNKNOWN_TEXT
            : DIMENSION_TARGETS[key]}
        </p>
      ) : null}
      <dl className="flex flex-col gap-1 text-xs leading-5 text-text-secondary">
        {cohortMedian !== undefined ? (
          <div className="flex justify-between">
            <dt>Cohort median</dt>
            <dd>{formatScore(cohortMedian)}</dd>
          </div>
        ) : null}
        {/*
          Issue #340: surface the raw cohort distribution so reviewers
          can see why a given raw maps to its normalized value (z-score
          with [-2, +2] clip means raw above mean can still produce a
          low normalized when the cohort spread is very wide). Renders
          nothing on legacy reports or std-zero dimensions.
        */}
        {dimension.cohort_stats ? (
          <div
            className="flex justify-between"
            data-testid="dimension-cohort-stats"
            title={
              `Cohort raw distribution (n=${dimension.cohort_stats.sample_size}): ` +
              `mean ${dimension.cohort_stats.mean.toFixed(1)}, ` +
              `std ${dimension.cohort_stats.stdev.toFixed(1)}, ` +
              `min ${dimension.cohort_stats.minimum.toFixed(1)}, ` +
              `max ${dimension.cohort_stats.maximum.toFixed(1)}`
            }
          >
            <dt>Raw distribution</dt>
            <dd>
              μ={dimension.cohort_stats.mean.toFixed(0)} σ={dimension.cohort_stats.stdev.toFixed(0)} (n={dimension.cohort_stats.sample_size})
            </dd>
          </div>
        ) : null}
        {topPerformer ? (
          <div className="flex justify-between">
            <dt>Top performer</dt>
            <dd>
              {topPerformer.name}: {formatScore(topPerformer.score)}
            </dd>
          </div>
        ) : null}
        {typeof dimension.weight === "number" && dimension.weight > 0 ? (
          <>
            <div className="flex justify-between">
              <dt>Weight in overall score</dt>
              <dd>{(dimension.weight * 100).toFixed(1)}%</dd>
            </div>
            <div className="flex justify-between">
              <dt>Contributes</dt>
              <dd>
                {(score * dimension.weight).toFixed(1)} of {(100 * dimension.weight).toFixed(1)} possible pts
              </dd>
            </div>
          </>
        ) : null}
      </dl>
    </section>
  );
}

const DIMENSION_TARGETS: Record<DimensionKey, string> = {
  metadata_completeness:
    "Top stores hit 90+ by filling size, brand, and category on every SKU.",
  content_quality:
    "Top stores hit 80+ with descriptions over 100 characters on most SKUs.",
  pricing_competitiveness:
    "100 = parity. Above 50 means cheaper than cohort on average.",
  polish_hygiene:
    "Top stores hit 95+ with real product photos on every SKU.",
  catalog_breadth:
    "Top stores hit 80+ by carrying flower, vape, edible, concentrate, and preroll.",
  freshness_activity:
    "Top stores hit 85+ with a live POS-to-menu sync and 90%+ in-stock listings.",
  merchandising:
    "Top stores hit 85+ with 50+ brands and balanced low/mid/high THC bands.",
  compliance_signals:
    "Top stores hit 85+ by disclosing THC% on every flower / vape / concentrate SKU and linking to COAs.",
};

function explainEvidence(
  key: DimensionKey | undefined,
  ev: Record<string, unknown>,
): string[] {
  if (!key) return [];
  const lines: string[] = [];
  switch (key) {
    case "metadata_completeness": {
      const total = num(ev.total);
      const complete = num(ev.complete_count);
      if (total) lines.push(`${complete}/${total} SKUs have all core fields`);
      const missing = ev.missing_by_field as Record<string, number> | undefined;
      if (missing) {
        const top = Object.entries(missing)
          .filter(([, v]) => v > 0)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2);
        for (const [field, count] of top) {
          lines.push(`${count} missing ${field}`);
        }
      }
      break;
    }
    case "content_quality": {
      const total = num(ev.total);
      const good = num(ev.good_content_count);
      const avg = num(ev.avg_desc_length);
      if (total) lines.push(`${good}/${total} have descriptions over 50 chars`);
      if (avg) lines.push(`Average description length: ${Math.round(avg)} chars`);
      break;
    }
    case "pricing_competitiveness": {
      const matched = num(ev.matched_product_count);
      const cohort = num(ev.cohort_size);
      // PR 5.2 (#168): backend renamed the field and flipped the sign so
      // positive = home is MORE EXPENSIVE than cohort. Fall back to the
      // legacy avg_delta_pct (positive = cheaper) for older payloads,
      // negating the value so the same conditional below renders the
      // correct English direction in either case.
      let delta = num(ev.avg_delta_pct_vs_cohort);
      if (delta === null) {
        const legacy = num(ev.avg_delta_pct);
        delta = legacy === null ? null : -legacy;
      }
      if (matched && cohort) {
        lines.push(`${matched} SKUs matched against ${cohort} competitor menus`);
      }
      if (delta !== null) {
        lines.push(
          delta > 0
            ? `${delta.toFixed(1)}% more expensive than cohort on average`
            : delta < 0
            ? `${Math.abs(delta).toFixed(1)}% cheaper than cohort on average`
            : "At parity with cohort on average",
        );
      }
      const reason = ev.reason as string | undefined;
      if (reason === "no_matched_products") {
        lines.push(
          "No SKU overlap with cohort. Improves with size + brand attribution.",
        );
      }
      break;
    }
    case "polish_hygiene": {
      const total = num(ev.total);
      const good = num(ev.good_count);
      const placeholder = num(ev.placeholder_image);
      const missing = num(ev.image_missing);
      if (total) lines.push(`${good}/${total} have valid name + image`);
      if (placeholder) lines.push(`${placeholder} use placeholder images`);
      if (missing) lines.push(`${missing} have no image`);
      break;
    }
    case "catalog_breadth": {
      // PR 2.5 (#202, #217): `distinct_categories` is now the set of
      // categories with real depth (3+ SKUs); placeholder categories
      // (1-2 SKUs) sit in `placeholder_categories` so the panel can
      // surface them as "you carry but not really" instead of letting
      // them inflate the count.
      const cats = ev.distinct_categories as string[] | undefined;
      const placeholders = ev.placeholder_categories as string[] | undefined;
      if (cats?.length) {
        lines.push(`Carries ${cats.length} categories: ${cats.join(", ")}`);
      } else if ((placeholders?.length ?? 0) > 0) {
        lines.push(
          `No categories meet the 3-SKU depth threshold. ${placeholders!.length} placeholder categor${
            placeholders!.length === 1 ? "y" : "ies"
          }.`,
        );
      }
      if (placeholders?.length && cats?.length) {
        lines.push(
          `${placeholders.length} placeholder categor${
            placeholders.length === 1 ? "y" : "ies"
          } below the 3-SKU depth threshold: ${placeholders.join(", ")}`,
        );
      }
      // PR 5.12 (#289): flagship-basket coverage feeds 10pt of the new
      // rubric. Surface the missing baskets so operators see exactly
      // which high-velocity sizes are absent rather than guessing why
      // the breadth score sits below a cohort peer's.
      const missingBaskets = ev.flagship_baskets_missing as string[] | undefined;
      if (missingBaskets?.length) {
        lines.push(
          `Missing flagship basket${missingBaskets.length === 1 ? "" : "s"}: ${missingBaskets.join(", ")}`,
        );
      }
      // Issue #325: must-carry depth gate verdict. Categories with
      // 1-9 SKUs are 'uncovered' (placeholder assortment, gap to close)
      // distinct from 'missing' (zero SKUs). Surfaces the legibility
      // fix the report needs - a 3-SKU concentrate section
      // should NOT read as a real assortment.
      const mustCarryGaps = ev.must_carry_gaps as string[] | undefined;
      const mustCarryTarget = ev.must_carry_depth_target as number | undefined;
      if (mustCarryGaps?.length && mustCarryTarget) {
        lines.push(
          `Below the ${mustCarryTarget}-SKU must-carry depth gate: ${mustCarryGaps.join(", ")}`,
        );
      }
      break;
    }
    case "freshness_activity": {
      const ratio = num(ev.instock_ratio);
      // Issue #291: when the cohort signal is structurally flat (every
      // menu reports 100% in-stock, default-value signature), the
      // dimension falls back to recency-only and the in-stock line
      // doesn't describe a real signal. Surface the caveat so operators
      // don't read 'in-stock 100%' as a hygiene clean bill that the
      // rubric didn't actually grade.
      const instockUnavailable = ev.instock_signal_unavailable === true;
      // Issue #169: the menu file is a snapshot, not a live POS feed. Say so, and
      // skip any "menu last updated" line.
      if (!instockUnavailable && ratio !== null) {
        lines.push(
          `${Math.round(ratio * 100)}% of SKUs in stock (from the menu file, not verified live)`,
        );
      }
      break;
    }
    case "merchandising": {
      const brands = num(ev.brand_count);
      const branded = num(ev.branded_ratio);
      if (brands) lines.push(`${brands} unique brands carried`);
      if (branded !== null) lines.push(`${Math.round(branded * 100)}% of SKUs have brand attribution`);
      break;
    }
    case "compliance_signals": {
      const total = num(ev.total);
      const thc = num(ev.thc_disclosed_count);
      const coa = num(ev.coa_hint_count);
      if (total && thc !== null) {
        lines.push(`${thc}/${total} SKUs disclose THC%`);
      }
      if (coa) lines.push(`${coa} SKUs reference lab/COA in description`);
      break;
    }
  }
  return lines;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
}
