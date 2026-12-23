// Report payload types, mirrors Plan 32-07 api/schemas/compare.py ReportPayload.
// Plan 32-13. Consumed by /market-scan/report/[id] server component + the
// 6 component primitives under components/compare/.

export type RunStatus =
  | "pending"
  | "reading"
  | "scoring"
  | "completed"
  | "failed"
  | "refunded";

export type DimensionKey =
  | "metadata_completeness"
  | "content_quality"
  | "pricing_competitiveness"
  | "polish_hygiene"
  | "catalog_breadth"
  | "freshness_activity"
  | "merchandising"
  | "compliance_signals";

// Phase 32 ship: cohort-derived fields (overall_score, dim_scores on leaderboard
// rows; cohort_median, top_performer on dimensions) are OPTIONAL because Phase
// 32.1 will land competitor scoring that populates them. Today's backend
// returns {id, name, miles} on leaderboard rows and no cohort stats on
// dimensions. Components must gracefully skip missing sections.
/**
 * Issue #315: chain-affiliation slug. The leaderboard renders the
 * corresponding label badge next to each competitor's name so the
 * operator reads 'independent' vs 'MSO' instead of a flat list.
 */
export type ChainAffiliation =
  | "independent"
  | "small_chain"
  | "regional_mso"
  | "national_mso";

export interface LeaderboardRow {
  // Backend alias: today's pipeline writes `id`; Phase 32.1 will rename to
  // `dispensary_id` + add city/state via JOIN. Support both during transition.
  dispensary_id?: string;
  id?: string;
  name: string;
  city?: string;
  state?: string;
  miles?: number;
  rank?: number;
  overall_score?: number;
  // Pipeline writes both shapes today: `dimensions` (the new key) and
  // `dim_scores` (legacy). Accept both for transition.
  dimensions?: Partial<Record<DimensionKey, number>>;
  dim_scores?: Partial<Record<DimensionKey, number>>;
  product_count?: number;
  category_breakdown?: Record<string, CategoryStats>;
  top_brands?: TopBrandEntry[];
  // Iteration 16: SKU-gap analysis vs the home menu.
  unique_sku_count?: number;
  unique_brand_count?: number;
  is_home?: boolean;
  /**
   * Issue #315: chain affiliation classification. `chain_affiliation` is
   * the machine slug; `chain_affiliation_label` is the user-facing badge.
   * `chain_size` is the live store count under the parent brand. All
   * three are optional - legacy reports predate the fields.
   */
  chain_affiliation?: ChainAffiliation;
  chain_affiliation_label?: string;
  chain_size?: number;
  /**
   * Issue #327: editorial classification of the dispensary's
   * neighborhood shape. NULL / absent on rows that haven't been
   * classified yet - the FE hides the badge entirely in that case.
   * 'urban' = walk-in city density; 'suburban_arterial' = drive-up
   * roadside; 'corridor' = highway pass-through; 'tourism' = anchored
   * to a tourism market (Vegas, Aspen, Denver corridors).
   */
  trade_area_type?:
    | "urban"
    | "suburban_arterial"
    | "corridor"
    | "tourism"
    | null;
}

/**
 * Issue #323: one row of the top_brands rollup. Headline `count` is the
 * brand's total SKUs on the menu; `top_category_share_pct` surfaces the
 * brand's strongest category share so 'Sample Brand (5 SKUs)' reads as
 * 'Sample Brand - 5 SKUs (50% of preroll)'. Category-share fields are optional
 * because (a) some brands carry SKUs without a category and (b) legacy
 * payloads predate the rollup.
 */
export interface TopBrandEntry {
  brand: string;
  count: number;
  top_category?: string;
  top_category_sku_count?: number;
  top_category_share_pct?: number;
}

/**
 * PR 5.2 (#176): each category carries a dose_unit flag telling the FE
 * how shoppers measure potency in that category. "pct" categories
 * (flower, preroll, vape, concentrate) disclose THC as a percent. "mg"
 * categories (edible, tincture, beverage, capsule, topical, accessory,
 * plant) are dosed in mg per serving and the avg_thc_pct value is
 * meaningless to a shopper. Optional for backward compatibility with
 * legacy report payloads that predate the flag.
 */
export type CategoryDoseUnit = "pct" | "mg";

export interface CategoryStats {
  count: number;
  avg_price_cents: number | null;
  min_price_cents: number | null;
  max_price_cents: number | null;
  median_price_cents: number | null;
  avg_thc_pct: number | null;
  dose_unit?: CategoryDoseUnit;
  brand_count: number;
  in_stock_pct: number;
  image_coverage_pct: number;
  size_coverage_pct: number;
  desc_coverage_pct: number;
  /**
   * PR 5.4 (#259): data-quality flags emitted by the extras pipeline.
   * Today the only known kind is ``{category}_thc_below_floor`` which
   * fires when the per-category average THC% sits below the
   * sub-form floor for that category. Optional; legacy payloads predate
   * the field and the FE treats undefined as no flags.
   */
  data_quality_flags?: string[];
}

export interface HomeSummary {
  product_count?: number;
  category_breakdown?: Record<string, CategoryStats>;
  top_brands?: TopBrandEntry[];
  last_menu_update_at?: string | null;
  price_index?: Record<
    string,
    {
      home_avg_cents: number;
      cohort_avg_cents: number;
      index: number;
      position: "over" | "under" | "at";
    }
  >;
  /**
   * Issue #301: brand attribution coverage. When the share drops below
   * 60%, brand-derived panels (top_brands, exclusive_brands,
   * brand_concentration) render with a low-confidence caveat so the
   * operator doesn't read 'TOP BRAND: X' as a reliable headline.
   */
  brand_attribution_pct?: number;
  brand_attributed_count?: number;
}

export interface CohortSummary {
  cohort_size?: number;
  avg_product_count?: number;
  median_product_count?: number;
  max_product_count?: number;
  category_avg?: Record<
    string,
    {
      avg_count: number;
      avg_price_cents: number | null;
      avg_thc_pct: number | null;
      avg_brand_count?: number | null;
      // PR 5.2 (#176): same dose_unit flag as CategoryStats. Optional
      // because legacy payloads predate the field.
      dose_unit?: CategoryDoseUnit;
    }
  >;
  unique_brand_count?: number;
  // Iter 48: per-store brand count avg - more useful comparison than the
  // union-across-cohort `unique_brand_count` which is always large.
  avg_brands_per_store?: number;
  freshness?: {
    oldest_read_at?: string;
    newest_read_at?: string;
    cohort_size?: number;
  };
}

/**
 * Issue #338: chassis-aware caveat on a dimension result. Today only
 * the catalog_breadth dimension carries this, fired when chassis is
 * brand_house so the FE can render 'Banner-narrowed - not directly
 * comparable to cohort' instead of letting the normalized 0 read as
 * a fix target on a deliberately narrow shelf.
 */
export interface DimensionChassisCaveat {
  reason: "brand_house";
  banner: string;
  message: string;
}

/**
 * Issue #340: cohort-stats payload that surfaces the raw-score
 * distribution behind the z-score normalization so reviewers can
 * verify why a given raw maps to its normalized value. `null` when the
 * std-zero / single-menu fallback fired (no cohort distribution to
 * show), undefined on legacy reports that predate the field.
 */
export interface DimensionCohortStats {
  sample_size: number;
  mean: number;
  stdev: number;
  minimum: number;
  maximum: number;
  median: number;
  raws: number[];
}

export interface DimensionResult {
  // Backend today writes `dimension` (string-typed to the engine's 8 keys);
  // FE historically expected `key`. Support both.
  dimension?: DimensionKey | string;
  key?: DimensionKey;
  label?: string;
  // Backend writes `score` (home-store score after normalization).
  score?: number;
  home_score?: number;
  cohort_median?: number;
  top_performer?: { name: string; score: number };
  weight: number;
  evidence: Record<string, unknown>;
  chassis_caveat?: DimensionChassisCaveat;
  cohort_stats?: DimensionCohortStats | null;
}

/** A CSV menu has no last-updated date and no stock status, so nobody can judge
 *  its freshness. Such a dimension is not a strength, a weakness, or advice. */
export function isFreshnessUnknown(d: DimensionResult): boolean {
  return (
    (d.key ?? d.dimension) === "freshness_activity" &&
    d.evidence?.age_hours == null &&
    d.evidence?.instock_ratio == null
  );
}

export const FRESHNESS_UNKNOWN_TEXT =
  "We can't judge freshness from a CSV menu, because the file has no last-updated date and no stock status. The score is a fixed default, not a finding.";

/**
 * PR 5.4 (#257): action-plan tier. ``action`` cards drive the top-3
 * executive sequence and the Now/Next/Later action plan. ``hygiene``
 * cards still ship in the report (CSV exports, full improvement list)
 * but render in a separate "Background hygiene" subsection so the +0.5
 * lift items don't crowd the headline plan. Optional - legacy payloads
 * predate the field and the FE defaults to ``action`` for those.
 */
export type ImprovementTier = "action" | "hygiene";

export interface ImprovementEntry {
  id?: string;
  // Legacy keys kept so the existing ImprovementCard component still works.
  headline?: string;
  uplift_points?: number;
  overall_impact?: number;
  effort_label?: string;
  // New keys from api/services/scoring/improvements.py (issue #51).
  dimension?: DimensionKey | string;
  title?: string;
  observation?: string;
  action?: string;
  estimated_impact?: number;
  severity?: "high" | "medium" | "low";
  /**
   * PR 5.4 (#257): action vs background-hygiene routing. Defaults to
   * ``"action"`` when undefined so the FE keeps the pre-tier behavior
   * on legacy reports.
   */
  tier?: ImprovementTier;
  /**
   * Issue #310: card header. The backend injects these on
   * every card with a known dimension (see _KPI_BY_DIM in
   * api/services/scoring/improvements.py). Optional on the wire so
   * older persisted reports still render.
   *   - moves_kpi: the primary metric the action lifts
   *   - protects_kpi: the guardrail that must not regress
   *   - proof_number: a week-1 leading indicator the operator checks
   *     to know the action is working
   */
  moves_kpi?: string;
  protects_kpi?: string;
  proof_number?: string;
  /**
   * Issue #314: split the single ambiguous duration label into
   * focused-work hours (analyst_hours) and calendar wait (data_window_days).
   * The Workload Reality Check sums analyst_hours only; the checkpoint
   * section surfaces data_window_days so operators don't conflate a
   * 30-day sell-through window with 30 hours of labor. Both optional
   * on the wire so older persisted reports still render.
   */
  analyst_hours?: number;
  data_window_days?: number;
  /**
   * Issue #311: NOW/NEXT/LATER capacity-aware bucket. Sits alongside
   * `tier` (action / hygiene): every action-tier card lands in either
   * NOW (week-1, capped at 1 per owner + 3 total + 30 focused hours)
   * or NEXT (rest of the 90-day plan). Hygiene-tier cards always land
   * in LATER. Optional on legacy payloads predating the assignment.
   */
  bucket?: "now" | "next" | "later";
  /**
   * Issue #309: 'Cut to fund / what this displaces' line. Only set
   * on add-SKU cards (merchandising / catalog_breadth) whose action
   * body doesn't already name a paired cut. Renders next to the
   * action so operators see the cut discipline at the same altitude
   * as the add. Pairs with the Cut Candidates panel (#316).
   */
  displaces?: string;
  /**
   * Issue #326: number of SKUs the per-improvement CSV would return
   * if the operator clicked Download. Computed by the backend using
   * the same predicates the CSV endpoint runs (csv_export.GAP_PREDICATES)
   * so the count cannot drift from the eventual download. The FE
   * uses this to hide the Download CSV button when zero so operators
   * don't click through to a 404. Absent on cards whose dimension
   * isn't exportable (strategic / aggregate cards).
   *
   * Issue #336: when the card declares a `scoped_count`, this number
   * tracks the scoped subset (not the full catalog gap). The CSV
   * endpoint truncates to the same scoped target, so what the
   * operator downloads matches what the card promised.
   */
  csv_predicted_count?: number;
  /**
   * Issue #336: realistic week-1/2 target the action body is sized
   * for (e.g. top-30 SKU description rewrite, top-20 placeholder
   * image swap). Pairs with `backlog_count` so the title can render
   * 'top-N (M in backlog)' instead of dumping the full gap into the
   * title and budgeting a 30-row action for it.
   */
  scoped_count?: number;
  /**
   * Issue #336: full catalog gap that the operator could eventually
   * close. Surfaces alongside `scoped_count` so the GM sees the
   * real backlog without having scoped_count and effort_hours drift
   * out of proportion.
   */
  backlog_count?: number;
  /**
   * Issue #335: per-card-template tag so analytics + downstream copy
   * tooling can distinguish brand_pickup from exclusivity from
   * cluster_collapse without parsing the title. moves_kpi /
   * protects_kpi / proof_number come from a per-template registry
   * when this is set; legacy reports without the field still render
   * with the dimension default.
   */
  card_template?: string;
}

export interface HeadlineInsight {
  kind: string;
  tone: "positive" | "negative" | "neutral";
  headline: string;
  detail: string;
}

export interface AssortmentRow {
  category: string;
  unit_label: string;
  sample_size: number;
  sufficient_sample: boolean;
  thresholds: { good_max: number; better_max: number } | null;
  home_counts: { good: number; better: number; best: number };
  cohort_counts: { good: number; better: number; best: number };
  missing_tiers: Array<"good" | "better" | "best">;
}

// Iter 64 — extras panels. Each section is independently optional so
// older runs (pre-extras) still render; the UI just hides empty panels.
export interface ThcPricingCurveCategory {
  category: string;
  home_efficiency: number;
  cohort_median: number;
  premium_pct: number;
  sample_size_home: number;
  sample_size_cohort: number;
  worst_offenders: Array<{
    name: string;
    brand: string | null;
    size: string | null;
    price_cents: number | null;
    thc_pct: number | null;
    efficiency: number;
  }>;
}
export interface PriceLadderTier {
  tier: "entry" | "mid" | "premium";
  price_range_cents: [number, number | null];
  home_skus: number;
  cohort_skus: number;
}
export interface PriceLadderRow {
  category: string;
  size_label: string;
  tiers: PriceLadderTier[];
  gaps: Array<"entry" | "mid" | "premium">;
  cohort_size: number;
  home_size: number;
}
export interface FormatCoverageRow {
  format: string;
  home_count: number;
  cohort_avg_count: number;
  cohort_carry_pct: number;
  is_gap: boolean;
  // PR 5.1c (#171): anchor brands per format. The
  // backend always emits the key, possibly as an empty list when no
  // anchors are mapped for the format.
  anchor_brands?: string[];
}
export type InflatedThcFormat =
  | "flower"
  | "preroll_vanilla"
  | "preroll_infused"
  | "vape_vanilla"
  | "vape_diamond"
  | "concentrate";

export interface InflatedThcOutlier {
  name: string;
  brand: string | null;
  category: string;
  // PR 2.1: which (category, format) bucket triggered the cap. Optional
  // because legacy report blobs predate this field.
  format?: InflatedThcFormat;
  thc_pct: number;
  cap: number;
  size: string | null;
}
export interface BrandDepthSummary {
  brand_count: number;
  median_skus_per_brand: number;
  singleton_pct: number;
  cohort_median_skus_per_brand?: number;
  cohort_singleton_pct?: number;
}
export interface SkuCountPosture {
  home_count: number;
  cohort_median: number;
  delta_pct: number;
  posture: "aligned" | "over_assorted" | "under_assorted";
  message: string;
}
export interface TierBandStats {
  min_cents: number;
  max_cents: number | null;
  centroid_cents: number;
  home_skus: number;
  cohort_skus: number;
}
export interface IndistinguishableCluster {
  low_cents: number;
  high_cents: number;
  sku_count: number;
  band: "value" | "mid" | "top";
}
export interface TierBandBasket {
  category: string;
  size_label: string;
  bands: {
    value: TierBandStats;
    mid: TierBandStats;
    top: TierBandStats;
  };
  missing_bands: Array<"value" | "mid" | "top">;
  indistinguishable_clusters: IndistinguishableCluster[];
  // PR 2.4 (#223): "not_carried" distinguishes "the store skipped this size
  // class entirely" from "the store has a band gap". Renderer should treat
  // it as context, not a defect.
  verdict:
    | "missing_mid"
    | "missing_anchor"
    | "fragmented"
    | "healthy"
    | "not_carried";
  cohort_size: number;
  home_size: number;
}
/**
 * PR 5.3 (#218): per-(category, brand) concentration risk row. Surfaces
 * one entry per category where a single brand owns >= 25% of the SKUs.
 * Risk bands use fixed thresholds so the FE can
 * pick label/colour without re-deriving the math.
 */
export type BrandConcentrationRiskBand = "watch" | "high" | "critical";

export interface BrandConcentrationRow {
  category: string;
  brand: string;
  sku_count: number;
  category_sku_count: number;
  share_pct: number;
  risk_band: BrandConcentrationRiskBand;
}

/**
 * PR 5.4 (#239): cohort-wide brand carry matrix. One row per brand that
 * appears on at least half of cohort menus, with the home dispensary's
 * SKU count for that brand (zero when the home doesn't carry it).
 */
export interface CohortBrandCarryRow {
  brand: string;
  cohort_carry_pct: number;
  cohort_store_count: number;
  cohort_total_skus: number;
  home_sku_count: number;
}

export interface ReportExtras {
  thc_pricing_curve?: { categories: ThcPricingCurveCategory[] };
  price_ladder_gaps?: { rows: PriceLadderRow[] };
  format_coverage?: {
    formats: FormatCoverageRow[];
    summary: string;
    gap_count: number;
  };
  inflated_thc_outliers?: {
    count: number;
    caps: Record<string, number>;
    items: InflatedThcOutlier[];
  };
  brand_depth?: BrandDepthSummary | Record<string, never>;
  sku_count_posture?: SkuCountPosture | Record<string, never>;
  tier_band_coverage?: { baskets: TierBandBasket[] };
  /** PR 5.3 (#218): per-category brand concentration risk. */
  brand_concentration?: { rows: BrandConcentrationRow[] };
  /**
   * PR 5.4 (#239): top brands the cohort carries broadly. Operator
   * reads this alongside the absolute Brands view to spot defensive vs
   * offensive gaps without parsing the full leaderboard. Optional;
   * legacy payloads predate the field.
   */
  cohort_brand_carry?: { rows: CohortBrandCarryRow[]; cohort_size: number };
  /**
   * Issue #316: candidate SKUs the operator can cut to fund every
   * add-SKU recommendation elsewhere in the report. Sourced from
   * indistinguishable price clusters, sub-cohort-floor price outliers,
   * and orphan-brand tails. Optional on legacy reports.
   */
  cut_candidates?: { candidates: CutCandidateRow[]; summary: string };
}

/**
 * Issue #316: one row of the cut-candidates panel. `reason` identifies
 * the failure mode the rule fired on; `reason_detail` is the inline
 * explanation the panel renders next to the SKU.
 */
export type CutCandidateReason =
  | "indistinguishable_cluster"
  | "price_outlier"
  | "orphan_brand_tail";

export interface CutCandidateRow {
  product_id: string;
  name: string;
  brand: string | null;
  category: string;
  size: string | null;
  price_cents: number | null;
  reason: CutCandidateReason;
  reason_detail: string;
}

/**
 * PR 4.1 (#156, #209): market-maturity tier from api/services/market_tier.py,
 * keyed off the home store's state. Drives the report-cover callout
 * plus tier-aware caveats on the pricing recommendation cards. When
 * `tier === "unknown"` (or the field is missing on legacy runs) the
 * cover callout is suppressed.
 */
export type MarketTier =
  | "saturated"
  | "mature"
  | "emerging"
  | "new"
  | "unknown";

export interface MarketContext {
  state: string | null;
  tier: MarketTier;
  tier_label: string;
  summary: string;
  pricing_note: string;
}

/**
 * PR 5.1d (#219): home store's positioning chassis classification.
 * Surfaced as "Your positioning chassis" in the Summary tab so the
 * operator sees which lens the report uses to frame recommendations.
 * Empty object on legacy runs that predate the field.
 */
export type PositioningChassisSlug =
  | "premium"
  | "value_volume"
  | "medical"
  | "lifestyle"
  | "brand_house"
  | "vendor_concentrated"
  | "undifferentiated";

/**
 * Issue #299 vendor-concentrated rows. Each entry names a category/brand
 * pair where the brand owns >=50% of the home menu's SKUs in that
 * category - i.e. a single-vendor exposure the operator should know about.
 */
export interface PositioningCriticalConcentration {
  category: string;
  brand: string;
  sku_count: number;
  category_sku_count: number;
  share_pct: number;
}

/**
 * Issue #317: format-chassis sub-block. Mirrors
 * api/services/scoring/positioning.py::classify_format_chassis. Stacks
 * with the positioning chassis - a Premium store can be Flower-led, a
 * Value/Volume can be Vape-led, and so on.
 */
export type FormatChassisSlug =
  | "flower_led"
  | "vape_led"
  | "concentrate_led"
  | "edible_led"
  | "balanced";

export interface FormatChassis {
  chassis: FormatChassisSlug;
  label: string;
  leading_category: string | null;
  leading_share_pct: number;
}

export interface PositioningChassis {
  chassis: PositioningChassisSlug;
  label: string;
  rationale: string;
  defensive_moats: string[];
  secondary?: PositioningChassisSlug | null;
  /**
   * Issue #300: only set when chassis === 'brand_house'. Canonical banner
   * name  used in copy.
   */
  banner?: string | null;
  /**
   * Issue #299: only set when chassis === 'vendor_concentrated'. Top-3
   * critical (>=50% category share) concentrations driving the verdict.
   */
  critical_concentrations?: PositioningCriticalConcentration[];
  /**
   * Issue #317: format chassis sub-block (flower-led, vape-led, etc.).
   * Always present when the positioning chassis is present - they ship
   * together so the FE renders both lenses without an extra fetch.
   */
  format_chassis?: FormatChassis;
}

export interface ReportPayload {
  run_id: string;
  run_status: RunStatus;
  tier: "free" | "paid";
  rubric_version: string;
  created_at: string;
  completed_at: string | null;
  home_store: {
    id: string;
    name: string;
    city: string;
    state: string;
  };
  overall_score: number;
  cohort_median?: number;
  rank?: number;
  cohort_size?: number;
  leaderboard: LeaderboardRow[];
  dimensions: DimensionResult[];
  improvements: ImprovementEntry[];
  home_summary?: HomeSummary;
  cohort_summary?: CohortSummary;
  headline_insights?: HeadlineInsight[];
  assortment_coverage?: AssortmentRow[];
  extras?: ReportExtras;
  market_context?: MarketContext;
  /**
   * PR 5.1d (#219): home store's positioning chassis. The Summary tab
   * renders this above "At a glance". Empty object on legacy runs.
   */
  positioning_chassis?: PositioningChassis | Record<string, never>;
  /**
   * PR 5.1d (#234): bench-absorption callout copy, computed server-
   * side from the total focused-work hours implied by the action plan.
   * null when the plan sits below the 60-hour floor or is empty.
   */
  bench_absorption_note?: string | null;
  /** Total estimated focused-work hours across all action cards. */
  effort_hours_total?: number;
  /**
   * PR 5.5 (#254): cannabis-industry buying-calendar context. Anchors
   * the action plan to where the operator sits on the 4/20 / 7/10 /
   * Croptober / Green Wednesday calendar so multi-week cards don't
   * land inside upcoming commitment windows. null on legacy reports.
   */
  calendar_context?: CalendarContext | null;
  /**
   * Issue #306: 5-field State Context block surfaced on the Summary
   * tab. Mirrors api/services/scoring/state_context.STATE_CONTEXT.
   * null when the home_state is missing or not yet seeded - the FE
   * hides the panel instead of rendering a half-filled placeholder.
   */
  state_context?: StateContextBlock | null;
  /**
   * Issue #307: federal-trigger context block surfaced on the Summary
   * tab. Mirrors api/services/scoring/federal_calendar.py. null when
   * the editorial event list is exhausted - FE hides the block rather
   * than rendering a stale empty list.
   */
  federal_trigger_context?: FederalTriggerContext | null;
  pdf_url?: string | null;
  /**
   * Issue #285: when the home menu has fewer than
   * MIN_SKUS_FOR_REPORT SKUs (default 25), the executor short-circuits
   * scoring and writes a sentinel payload with menu_status='empty_menu'.
   * The FE renders an "we couldn't read your menu" panel instead of the
   * scored UI.
   */
  menu_status?: "empty_menu";
  home_product_count?: number;
}

/**
 * PR 5.5 (#254): payload shape mirrors
 * api/services/scoring/calendar.py::calendar_context. `next_peak` and
 * `caveat` can each be absent on legacy reports.
 */
export interface CalendarContextNextPeak {
  name: string;
  date: string;
  weeks_until: number;
}

export interface CalendarContext {
  current_mode: string;
  next_peak: CalendarContextNextPeak | null;
  caveat: string | null;
  /**
   * Issue #331: true when current_mode was overridden because the
   * market_tier (e.g. emerging NJ/NY) didn't match the peak's default
   * mode (e.g. post-4/20 markdown). Optional for legacy payloads.
   */
  tier_adjusted?: boolean;
}

/**
 * Issue #307: federal-trigger calendar. Editorial table of upcoming
 * DOJ / DEA / Farm Bill / SAFER events surfaced on the Summary tab so
 * Ops Leaders plan against trigger events, not the calendar. Mirrors
 * api/services/scoring/federal_calendar.py::federal_trigger_context.
 * `null` when the editorial list is exhausted; FE hides the block.
 */
export interface FederalTriggerEvent {
  date: string;
  label: string;
  why: string;
  weeks_until: number;
  /**
   * Issue #332: per-state impact tag. Drives the badge next to the
   * event date so a NJ operator doesn't read 'Farm Bill hemp reset'
   * as load-bearing when the state already restricts intoxicating-
   * hemp. Optional for legacy reports that pre-date the field.
   */
  impact?: "low" | "medium" | "high";
}

export interface FederalTriggerLocalEvent {
  date: string;
  label: string;
  why: string;
  weeks_until: number;
}

export interface FederalTriggerContext {
  events: FederalTriggerEvent[];
  synthesis: string;
  /**
   * Issue #332: optional state-local rule context surfaced under the
   * federal triggers so the block isn't purely federal. Backend
   * attaches this only when home_state has a known imminent rule
   * window on file (`_LOCAL_RULE_CONTEXT`).
   */
  local?: FederalTriggerLocalEvent;
  /**
   * Issue #332: home state echoed back so the FE can render
   * 'For your NJ store...' framing alongside the impact badges.
   */
  state?: string;
}

/**
 * Issue #306: 5-field State Context block surfaced on the Summary
 * tab. Mirrors the serializer in api/services/pipeline/executor.py
 * (_state_context_payload). Every field is required when the block
 * is present so the FE can render every row without optional chains
 * everywhere - emit null at the ReportPayload level instead.
 */
export interface StateContextBlock {
  state: string | null;
  regulator_name: string;
  regulator_rule_cite: string;
  label_pattern: string;
  track_and_trace: string;
  tax_stack: string;
  last_major_rule_change: string;
}

// PR 3.7 (refs #152): canonical Title Case at the source so the printed
// ToC, body section headings, and on-screen tabs all read consistently
// (the ToC used to re-title-case its entries, which masked the lowercase
// drift on freshness_activity + compliance_signals).
export const DIMENSION_LABELS: Record<DimensionKey, string> = {
  metadata_completeness: "Metadata Completeness",
  content_quality: "Content Quality",
  pricing_competitiveness: "Pricing Competitiveness",
  polish_hygiene: "Polish & Hygiene",
  catalog_breadth: "Catalog Breadth & Depth",
  freshness_activity: "Menu Sync Hygiene",
  merchandising: "Merchandising",
  compliance_signals: "Disclosure Hygiene",
};

export const DIMENSION_ORDER: DimensionKey[] = [
  "metadata_completeness",
  "content_quality",
  "pricing_competitiveness",
  "polish_hygiene",
  "catalog_breadth",
  "freshness_activity",
  "merchandising",
  "compliance_signals",
];

export function formatScore(value: number): string {
  return Math.round(value).toString();
}

export function rankLabel(rank: number): string {
  return `#${rank}`;
}

export function dimLabel(key: DimensionKey): string {
  return DIMENSION_LABELS[key];
}

export function daysOld(iso: string): number {
  const created = new Date(iso).getTime();
  const now = Date.now();
  return Math.floor((now - created) / (1000 * 60 * 60 * 24));
}

/**
 * PR 5.4 (#257): partition improvement cards into action vs background
 * hygiene tiers. Cards with ``tier === "hygiene"`` route to the
 * background-hygiene subsection; everything else (including legacy
 * cards without the field) stays in the headline action plan.
 */
export function splitImprovementsByTier(
  improvements: ImprovementEntry[],
): { action: ImprovementEntry[]; hygiene: ImprovementEntry[] } {
  const action: ImprovementEntry[] = [];
  const hygiene: ImprovementEntry[] = [];
  for (const entry of improvements) {
    if (entry.tier === "hygiene") {
      hygiene.push(entry);
    } else {
      action.push(entry);
    }
  }
  return { action, hygiene };
}

/**
 * Issue #311: partition action-plan cards into the NOW / NEXT / LATER
 * buckets the backend assigned (see api/services/scoring/improvements.py
 * _assign_now_next_later). NOW is week-1 focus (capped at 1 per owner,
 * 3 total, 30 focused hours), NEXT rounds out the 90-day plan, LATER
 * holds the hygiene cards.
 *
 * Cards without an explicit bucket fall through to NEXT for action-tier
 * legacy payloads and LATER for hygiene-tier ones so older reports
 * still render predictably.
 */
export function splitImprovementsByBucket(
  improvements: ImprovementEntry[],
): {
  now: ImprovementEntry[];
  next: ImprovementEntry[];
  later: ImprovementEntry[];
} {
  const now: ImprovementEntry[] = [];
  const next: ImprovementEntry[] = [];
  const later: ImprovementEntry[] = [];
  for (const entry of improvements) {
    if (entry.bucket === "now") {
      now.push(entry);
    } else if (entry.bucket === "later") {
      later.push(entry);
    } else if (entry.bucket === "next") {
      next.push(entry);
    } else if (entry.tier === "hygiene") {
      later.push(entry);
    } else {
      next.push(entry);
    }
  }
  return { now, next, later };
}
