"use client";

import type { ReactElement } from "react";
import { ImprovementCard } from "./ImprovementCard";
import { ScoreGauge } from "./ScoreGauge";
import {
  DIMENSION_LABELS,
  formatScore,
  FRESHNESS_UNKNOWN_TEXT,
  isFreshnessUnknown,
  type DimensionKey,
  type DimensionResult,
  type ImprovementEntry,
} from "@/lib/compare/report";

export interface DimensionSectionProps {
  dimension: DimensionResult;
  // ALL improvements off the report payload. The component filters down
  // to its own dimension internally so callers don't need to thread a
  // pre-filtered list per section.
  improvements: ImprovementEntry[];
  // Optional cohort size for label copy ("of N stores"). Not yet
  // surfaced visually; reserved for PR 3.2 / 3.3 consumers that want
  // contextualized percentile copy on a per-section basis.
  cohortSize?: number;
  // PR 3.3 will use this to drop on-screen-only chrome from the print
  // path. Today the section renders the same in both modes, but the
  // prop is wired so PR 3.3 doesn't need to change the public API.
  forPrint?: boolean;
}

/**
 * DimensionSection: one of the 8 score dimensions rendered as a
 * full-width, anchorable section. PR 3.1 (refs #152) introduces this
 * as the seam for PR 3.2 (8 dimension tabs in the web view) and PR 3.3
 * (8 per-dim PDF pages with anchor-driven ToC links from PR 3.4).
 *
 * Renders top-to-bottom:
 *   1. Heading (h2 with id={`dim-${key}`}) so the PDF ToC can deep-link.
 *   2. Score visual (ScoreGauge) with cohort + top-performer ticks.
 *   3. "Inputs that drove the score" - a generic, defensive
 *      key-value renderer for the variable-shape evidence map.
 *   4. Recommended improvements filtered to this dimension only.
 *   5. "See full action plan ->" link to the Improvements tab.
 */
export function DimensionSection({
  dimension,
  improvements,
  forPrint = false,
}: DimensionSectionProps): ReactElement {
  const key = (dimension.key ?? dimension.dimension) as
    | DimensionKey
    | string
    | undefined;
  const keyString = typeof key === "string" ? key : "";
  const rawLabel =
    dimension.label ??
    (key && DIMENSION_LABELS[key as DimensionKey]) ??
    String(dimension.dimension ?? "Dimension");
  const label = titleCase(rawLabel);
  const score = dimension.home_score ?? dimension.score ?? 0;
  const cohortMedian = dimension.cohort_median;
  const topPerformer = dimension.top_performer;
  const freshnessUnknown = isFreshnessUnknown(dimension);
  const matched = improvements.filter((imp) => {
    if (!keyString) return false;
    const impDim = (imp.dimension ?? "") as string;
    return impDim === keyString;
  });

  return (
    <section
      className="flex flex-col gap-5 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="dimension-section"
      data-dimension-key={keyString}
    >
      <header className="flex flex-col gap-1">
        <h2
          id={keyString ? `dim-${keyString}` : undefined}
          className="text-lg leading-7 font-semibold text-text-primary"
        >
          {label}
        </h2>
        {typeof dimension.weight === "number" && dimension.weight > 0 ? (
          <p className="text-xs leading-5 text-text-secondary">
            {(dimension.weight * 100).toFixed(1)}% of overall score
          </p>
        ) : null}
      </header>

      <div className="flex flex-col gap-3">
        <ScoreGauge
          score={score}
          cohortMedian={cohortMedian}
          topPerformerScore={topPerformer?.score}
          size="display"
        />
        <dl
          className="flex flex-col gap-1 text-xs leading-5 text-text-secondary"
          data-testid="dimension-section-scoreboard"
        >
          {cohortMedian !== undefined ? (
            <div className="flex justify-between">
              <dt>Cohort median</dt>
              <dd>{formatScore(cohortMedian)}</dd>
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
        </dl>
      </div>

      <section
        className="flex flex-col gap-2"
        data-testid="dimension-section-evidence"
      >
        <h3 className="text-sm leading-6 font-semibold text-text-primary">
          Inputs that drove the score
        </h3>
        {freshnessUnknown ? (
          <p className="text-sm leading-6 text-text-secondary">
            {FRESHNESS_UNKNOWN_TEXT}
          </p>
        ) : (
          <EvidenceList evidence={dimension.evidence ?? {}} />
        )}
      </section>

      {freshnessUnknown ? null : (
      <section
        className="flex flex-col gap-3"
        data-testid="dimension-section-improvements"
      >
        <h3 className="text-sm leading-6 font-semibold text-text-primary">
          Recommended improvements
        </h3>
        {matched.length === 0 ? (
          <p className="text-sm leading-6 text-text-secondary">
            No specific recommendations for this dimension. You are on par
            with or above your cohort here.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {matched.map((imp, i) => (
              <ImprovementCard key={imp.id ?? `${keyString}-imp-${i}`} entry={imp} />
            ))}
          </div>
        )}
      </section>
      )}

      {forPrint ? null : (
        <a
          href="?tab=improvements"
          className="self-start text-sm leading-6 font-medium text-mint hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        >
          See full action plan -&gt;
        </a>
      )}
    </section>
  );
}

interface EvidenceListProps {
  evidence: Record<string, unknown>;
}

/**
 * PR 5.13 (#280): keys that name internal scoring rubric internals
 * rather than operator-actionable facts. Hide them rather than rename
 * them - they were created for scoring math, not for reading. Examples
 * found in reports:
 *
 *  - `bonus` / `bonus_points`: a +25 nudge applied by the catalog
 *    breadth scorer when min_skus_per_category is met. Operator has
 *    no actionable handle here.
 *  - `min_skus_per_category`, `placeholder_categories`: scoring
 *    thresholds; useful for the rubric author, not the GM.
 *  - `*_score` sub-component scores (thc_score, branded_score,
 *    variety_score, instock_score, recency_score): not the dimension
 *    score the operator reads at the top of the section, so they look
 *    like duplicate / contradictory numbers.
 *  - `real_categories`: duplicates `distinct_categories` verbatim.
 *  - `name_bad`, `placeholder_hits`: internal counters; the recommend
 *    improvements section already surfaces the actionable form.
 */
const EVIDENCE_HIDDEN_KEYS: ReadonlySet<string> = new Set([
  // Scoring-rubric internals: applied by the engine, no operator handle.
  "bonus",
  "bonus_points",
  "min_skus_per_category",
  "placeholder_categories",
  // Duplicate of `distinct_categories` - same list under another name.
  "real_categories",
  // Counters that are already actioned by the recommended-improvements
  // block; surfacing the raw count alongside the action text just
  // duplicates the same information.
  "name_bad",
  "placeholder_hits",
  // sizes_by_category is a debug aid; the depth_by_category panel
  // already tells the operator how broad each category is.
  "sizes_by_category",
]);
//
// NOTE: sub-component scores (thc_score, branded_score, variety_score,
// instock_score, recency_score) deliberately stay visible per PR 3.8's
// contract (issue #264). They appear under their canonical labels so the
// operator can read what drives the headline dimension score.
//

function EvidenceList({ evidence }: EvidenceListProps): ReactElement {
  const entries = Object.entries(evidence).filter(
    ([k, v]) =>
      v !== null && v !== undefined && !EVIDENCE_HIDDEN_KEYS.has(k),
  );
  if (entries.length === 0) {
    return (
      <p className="text-xs leading-5 text-text-secondary">
        No additional inputs surfaced for this dimension.
      </p>
    );
  }
  return (
    <dl className="flex flex-col gap-2 text-xs leading-5 text-text-primary">
      {entries.map(([rawKey, value]) => (
        <div key={rawKey} className="flex flex-col gap-1">
          <dt className="font-medium text-text-secondary">
            {humanizeKey(rawKey)}
          </dt>
          <dd>
            <EvidenceValue value={value} rawKey={rawKey} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function EvidenceValue({
  value,
  rawKey,
}: {
  value: unknown;
  /** PR 3.8 (refs #152): the parent key name controls value formatting
   *  for percent/ratio fields - "branded_ratio: 0.33" reads as "33%",
   *  "avg_delta_pct: -4.38" reads as "-4.38%". Falls back to the
   *  raw-number formatter for unknown keys. */
  rawKey?: string;
}): ReactElement {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <span className="text-text-secondary">(empty)</span>;
    }
    return (
      <ul className="ml-4 list-disc space-y-0.5">
        {value.map((item, i) => (
          <li key={i}>
            <EvidenceValue value={item} />
          </li>
        ))}
      </ul>
    );
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== null && v !== undefined,
    );
    if (entries.length === 0) {
      return <span className="text-text-secondary">(empty)</span>;
    }
    return (
      <ul className="ml-4 list-disc space-y-0.5">
        {entries.map(([k, v]) => (
          <li key={k}>
            <span className="text-text-secondary">{humanizeKey(k)}: </span>
            <EvidenceValue value={v} rawKey={k} />
          </li>
        ))}
      </ul>
    );
  }
  if (typeof value === "boolean") {
    return <span>{value ? "Yes" : "No"}</span>;
  }
  if (typeof value === "number") {
    return (
      <span className="tabular-nums">{formatEvidenceNumber(value, rawKey)}</span>
    );
  }
  if (typeof value === "string") {
    return <span>{value}</span>;
  }
  // Defensive fallback for anything else (e.g. bigint, symbol). Stringify
  // so we never throw on an unexpected shape from a future scoring change.
  return <span>{String(value)}</span>;
}

/**
 * PR 3.8 (refs #152): explicit override map for evidence key labels.
 * The generic title-caser below first-letter-only-capitalizes
 * ("coa hint count" -> "Coa hint count"), which butchers acronyms
 * (COA, THC) and the abbreviations the scorer emits (desc, pct).
 * The override map lookup runs before the fallback so the renderer
 * prints "COA references" / "THC ratio" / "Avg description length"
 * verbatim. Anything not in the map still flows through the generic
 * title-caser.
 */
const KEY_LABEL_OVERRIDES: Readonly<Record<string, string>> = {
  coa_ratio: "COA ratio",
  coa_hint_count: "COA references",
  coa_disclosed_count: "COA disclosed count",
  thc_ratio: "THC ratio",
  thc_score: "THC score",
  thc_disclosed_count: "THC disclosed count",
  thc_band_coverage: "THC band coverage",
  avg_thc_pct: "Avg THC %",
  avg_desc_length: "Avg description length",
  avg_delta_pct: "Avg delta (legacy, cheaper +)",
  // PR 5.2 (#168): new key with natural English sign convention -
  // positive = home is more expensive than cohort.
  avg_delta_pct_vs_cohort: "Avg price vs cohort (more expensive +)",
  instock_ratio: "In-stock ratio",
  instock_score: "In-stock score",
  age_hours: "Hours since menu update",
  branded_ratio: "Branded ratio",
  branded_score: "Branded score",
  variety_score: "Variety score",
  brand_count: "Brand count",
  good_count: "Products with good content",
  good_content_count: "Products with good content",
  placeholder_hits: "Placeholder copy hits",
  placeholder_image: "Products with placeholder images",
  image_missing: "Products missing images",
  broken_image: "Products with broken image URLs",
  low_res_image: "Products with low-resolution images (under 400px)",
  name_bad: "Bad product names",
  complete_count: "Complete records",
  matched_by_name: "Matched by name",
  matched_by_size: "Matched by size",
  matched_by_category: "Matched by category",
  matched_product_count: "Matched products",
  unmatched_count: "Unmatched products",
  cohort_size: "Cohort size",
  benchmark_group_count_name: "Benchmark group: name",
  benchmark_group_count_size: "Benchmark group: size",
  benchmark_group_count_category: "Benchmark group: category",
  category_count: "Category count",
  depth_by_category: "Depth by category",
  distinct_categories: "Distinct categories",
  bonus: "Bonus points",
  total: "Total products",
  recency_score: "Recency score",
};

/**
 * PR 3.8 (refs #152): explicit format map for evidence values that
 * need a unit suffix. The renderer can't infer "0.33" should be "33%"
 * without context, so each percent / ratio key is declared here.
 *
 * - `percent_from_decimal`: backend value is a 0-1 fraction; multiply
 *    by 100 and append "%" (so 0.33 -> "33%", 1 -> "100%").
 * - `percent_already`: backend value is already in percent units;
 *    just append "%" (so -4.38 -> "-4.38%").
 *
 * Edge cases worth calling out: `recency_score` is a 0-100 score (no
 * unit). `avg_thc_pct` is already in percent units. Score fields
 * (*_score) deliberately skip the percent treatment since they are
 * 0-100 composite scores, not percentages.
 */
type ValueFormat = "percent_from_decimal" | "percent_already";

const KEY_VALUE_FORMAT: Readonly<Record<string, ValueFormat>> = {
  coa_ratio: "percent_from_decimal",
  thc_ratio: "percent_from_decimal",
  branded_ratio: "percent_from_decimal",
  instock_ratio: "percent_from_decimal",
  avg_delta_pct: "percent_already",
  avg_delta_pct_vs_cohort: "percent_already",
  avg_thc_pct: "percent_already",
};

/** snake_case / kebab-case / camelCase -> "Snake case" sentence form,
 *  with an explicit override for known acronyms + abbreviations. */
function humanizeKey(raw: string): string {
  const override = KEY_LABEL_OVERRIDES[raw];
  if (override) return override;
  const spaced = raw
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();
  if (!spaced) return raw;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Numbers: at most 2 decimals, no trailing zeros, integers stay clean. */
function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) return n.toString();
  // toFixed(2) then trim trailing zeros + trailing decimal point.
  const fixed = n.toFixed(2);
  return fixed.replace(/\.?0+$/, "");
}

/** Format an evidence numeric value, applying the percent / ratio
 *  unit suffix when the rawKey is registered in KEY_VALUE_FORMAT. */
function formatEvidenceNumber(n: number, rawKey?: string): string {
  if (rawKey) {
    const format = KEY_VALUE_FORMAT[rawKey];
    if (format === "percent_from_decimal") {
      return `${formatNumber(n * 100)}%`;
    }
    if (format === "percent_already") {
      return `${formatNumber(n)}%`;
    }
  }
  return formatNumber(n);
}

/** Title-case a label without mangling acronyms in the middle of words. */
function titleCase(label: string): string {
  if (!label) return label;
  return label
    .split(" ")
    .map((word) => {
      if (!word) return word;
      // Preserve already-cased words like "&" or "MSO".
      if (/[A-Z]/.test(word.slice(1))) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}
