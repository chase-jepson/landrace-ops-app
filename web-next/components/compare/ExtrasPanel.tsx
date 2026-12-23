import type { ReactElement } from "react";
import type {
  BrandDepthSummary,
  FormatCoverageRow,
  InflatedThcOutlier,
  PriceLadderRow,
  ReportExtras,
  SkuCountPosture,
  ThcPricingCurveCategory,
  TierBandBasket,
} from "@/lib/compare/report";

export interface ExtrasPanelProps {
  extras: ReportExtras;
  /** PR 2.4 (#175): when true, renders a one-line caveat in the Quality
   *  Band Coverage panel acknowledging the cohort spans state lines. */
  cohortIsMultiState?: boolean;
}

const CATEGORY_LABEL: Record<string, string> = {
  flower: "Flower",
  preroll: "Pre-roll",
  "pre-roll": "Pre-roll",
  vape: "Vape",
  edible: "Edible",
  concentrate: "Concentrate",
};

function formatCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "-";
  return `$${(cents / 100).toFixed(2)}`;
}

function ThcPricingCurveCard({
  rows,
}: {
  rows: ThcPricingCurveCategory[];
}): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <section
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="extras-thc-pricing-curve"
      aria-label="THC-pricing power curve"
    >
      <div>
        <h3 className="text-base font-semibold text-text-primary">
          Potency premium index
        </h3>
        <p className="text-sm text-text-secondary">
          Cents per gram, per percent THC. Higher means shoppers pay you more for
          the same potency than they pay your cohort.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {rows.map((r) => {
          const sign = r.premium_pct > 0 ? "+" : "";
          const tone =
            r.premium_pct > 10
              ? "text-warn"
              : r.premium_pct < -10
                ? "text-mint"
                : "text-text-primary";
          return (
            <div
              key={r.category}
              className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg p-4"
            >
              <div className="flex items-baseline justify-between">
                <span className="text-sm uppercase tracking-wide text-text-secondary">
                  {CATEGORY_LABEL[r.category] ?? r.category}
                </span>
                <span className={`text-lg font-semibold ${tone}`}>
                  {sign}
                  {r.premium_pct.toFixed(1)}%
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs text-text-secondary">
                <div>
                  <div className="text-text-muted">Your $/g/THC%</div>
                  <div className="text-sm text-text-primary">
                    {r.home_efficiency.toFixed(2)}c
                  </div>
                </div>
                <div>
                  <div className="text-text-muted">Cohort median</div>
                  <div className="text-sm text-text-primary">
                    {r.cohort_median.toFixed(2)}c
                  </div>
                </div>
              </div>
              {r.worst_offenders.length > 0 ? (
                <div className="border-t border-border pt-3">
                  <div className="text-xs uppercase tracking-wide text-text-muted">
                    Potency-premium audit candidates
                  </div>
                  <ul className="mt-2 flex flex-col gap-1 text-sm text-text-primary">
                    {r.worst_offenders.slice(0, 5).map((o) => (
                      <li
                        key={`${o.brand ?? ""}-${o.name}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate">
                          {o.brand ? `${o.brand} - ` : ""}
                          {o.name}
                          {o.size ? ` (${o.size})` : ""}
                        </span>
                        <span className="shrink-0 text-text-secondary">
                          {formatCents(o.price_cents)} / {o.thc_pct?.toFixed(1)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p
                    className="mt-2 text-xs text-text-secondary"
                    data-testid={`retier-sell-through-caveat-${r.category}`}
                  >
                    Audit list, not a sell-down list. Don&apos;t re-tier
                    without sell-through context: if a SKU is moving at
                    velocity, the $/g/THC reads as &quot;paying for brand&quot;
                    not &quot;paying for THC&quot; - leave it alone.
                  </p>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function PriceLadderCard({
  rows,
}: {
  rows: PriceLadderRow[];
}): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <section
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="extras-price-ladder"
      aria-label="Price ladder gaps"
    >
      <div>
        <h3 className="text-base font-semibold text-text-primary">
          Price ladder coverage
        </h3>
        <p className="text-sm text-text-secondary">
          Tiers your cohort carries but you don&apos;t. Mid-tier matters most -
          that&apos;s where 55-65% of volume lands. Skipping the entry or premium
          tier can be a deliberate positioning choice.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-text-muted">
              <th className="py-2 pr-4">Category</th>
              <th className="py-2 pr-4">Size</th>
              <th className="py-2 pr-4">Entry</th>
              <th className="py-2 pr-4">Mid</th>
              <th className="py-2 pr-4">Premium</th>
              <th className="py-2 pr-4">Gap</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const gapSet = new Set(r.gaps);
              return (
                <tr
                  key={`${r.category}-${r.size_label}`}
                  className="border-t border-border"
                >
                  <td className="py-2 pr-4 capitalize text-text-primary">
                    {CATEGORY_LABEL[r.category] ?? r.category}
                  </td>
                  <td className="py-2 pr-4 text-text-secondary">
                    {r.size_label}
                  </td>
                  {r.tiers.map((t) => (
                    <td
                      key={t.tier}
                      className={`py-2 pr-4 ${
                        gapSet.has(t.tier)
                          ? "font-semibold text-warn"
                          : "text-text-primary"
                      }`}
                    >
                      {t.home_skus} / {t.cohort_skus}
                    </td>
                  ))}
                  <td className="py-2 pr-4 text-warn">
                    {r.gaps.map((g) => g).join(", ")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-text-muted">
          Cells show: your SKUs / cohort SKUs in that tier.
        </p>
      </div>
    </section>
  );
}

function FormatCoverageCard({
  rows,
  summary,
  gapCount,
}: {
  rows: FormatCoverageRow[];
  summary: string;
  gapCount: number;
}): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <section
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="extras-format-coverage"
      aria-label="Concentrate format coverage"
    >
      <div>
        <h3 className="text-base font-semibold text-text-primary">
          Concentrate format mix
        </h3>
        <p className="text-sm text-text-secondary">
          {summary} A &quot;gap&quot; means your cohort widely carries the format and
          you don&apos;t. If a format doesn&apos;t fit your positioning, it&apos;s fine to
          skip - this panel is intelligence, not a checklist.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {rows.map((r) => {
          const anchors = r.anchor_brands ?? [];
          const showAnchors = r.is_gap && anchors.length > 0;
          return (
            <div
              key={r.format}
              className={`flex flex-col gap-2 rounded-[var(--radius-card)] border px-3 py-2 ${
                r.is_gap
                  ? "border-warn bg-warn/5"
                  : "border-border bg-bg"
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm capitalize text-text-primary">
                  {r.format}
                </span>
                <span className="flex items-center gap-3 text-xs text-text-secondary">
                  <span>You: {r.home_count}</span>
                  <span>Cohort: {r.cohort_avg_count.toFixed(1)} avg</span>
                  <span>{r.cohort_carry_pct.toFixed(0)}% carry</span>
                  {r.is_gap ? (
                    <span className="rounded-full bg-warn/15 px-2 py-0.5 text-warn">
                      Gap
                    </span>
                  ) : null}
                </span>
              </div>
              {showAnchors ? (
                <p
                  className="text-xs text-text-secondary"
                  data-testid={`format-anchor-brands-${r.format}`}
                >
                  Anchor brands: {anchors.join(", ")}.
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      {gapCount > 0 ? (
        <p className="text-xs text-text-muted">
          {gapCount} format gap{gapCount === 1 ? "" : "s"} above. Use the
          anchor brands as a starting brand list when you talk to your
          distributor.
        </p>
      ) : null}
    </section>
  );
}

const FORMAT_LABEL: Record<string, string> = {
  flower: "Flower",
  preroll_vanilla: "Pre-roll (vanilla)",
  preroll_infused: "Pre-roll (infused)",
  vape_vanilla: "Vape (distillate)",
  vape_diamond: "Vape (liquid diamonds)",
  concentrate: "Concentrate",
};

function InflatedThcCard({
  count,
  items,
}: {
  count: number;
  items: InflatedThcOutlier[];
}): ReactElement | null {
  if (count === 0) return null;
  // PR 2.1: split flagged items by format so the panel can report
  // "X infused, Y vanilla" instead of conflating them. Legitimate
  // infused pre-rolls (35-55%+ combined-THC) are
  // already excluded from `items`; only over-cap declarations land here.
  const formatCounts = items.reduce<Record<string, number>>((acc, it) => {
    const key = it.format ?? it.category ?? "unknown";
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  const breakdown = Object.entries(formatCounts)
    .map(([fmt, n]) => `${n} ${FORMAT_LABEL[fmt] ?? fmt}`)
    .join(", ");
  return (
    <section
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-warn bg-warn/5 p-6"
      data-testid="extras-inflated-thc"
      aria-label="Implausible THC declarations"
    >
      <div>
        <h3 className="text-base font-semibold text-warn">
          Out-of-bound THC declarations
        </h3>
        <p className="text-sm text-text-secondary">
          {count} {count === 1 ? "SKU declares" : "SKUs declare"} a THC%
          {" "}above the physical ceiling for its format
          {breakdown ? ` (${breakdown})` : ""}. For chain operators these
          almost always trace back to a vendor data feed or POS-config
          issue worth fixing once at the pipeline level rather than
          store-by-store. Mislabeled potency degrades menu trust, breaks
          potency-based filters, and compounds across every storefront
          serving the same data.
        </p>
        <p className="mt-2 text-xs text-text-muted">
          Infused pre-rolls (diamond-coated, moon rocks, distillate-mixed)
          and liquid-diamond vape carts have higher caps and are not in
          this list - only declarations beyond what those formats can
          legitimately produce.
        </p>
      </div>
      <ul className="flex flex-col gap-2 text-sm text-text-primary">
        {items.map((it) => (
          <li
            key={`${it.brand ?? ""}-${it.name}`}
            className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-bg p-3"
          >
            <span className="truncate">
              {it.brand ? `${it.brand} - ` : ""}
              {it.name}
              {it.size ? ` (${it.size})` : ""}
              {it.format ? (
                <span className="ml-2 text-xs text-text-muted">
                  {FORMAT_LABEL[it.format] ?? it.format}
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-warn">
              {it.thc_pct.toFixed(1)}% (cap {it.cap.toFixed(0)}%)
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SkuCountPostureCard({
  data,
}: {
  data: SkuCountPosture;
}): ReactElement {
  const tone =
    data.posture === "aligned"
      ? "border-mint-glow bg-mint-soft"
      : data.posture === "over_assorted"
        ? "border-warn bg-warn/5"
        : "border-border bg-bg-elevated";
  return (
    <section
      className={`flex flex-col gap-3 rounded-[var(--radius-card)] border p-6 ${tone}`}
      data-testid="extras-sku-posture"
      aria-label="SKU count posture"
    >
      <div>
        <h3 className="text-base font-semibold text-text-primary">
          Assortment size posture
        </h3>
        <p className="text-sm text-text-secondary">
          {data.message}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-3 text-sm">
        <Stat label="Your SKUs" value={data.home_count.toLocaleString()} />
        <Stat
          label="Cohort median"
          value={data.cohort_median.toLocaleString()}
        />
        <Stat
          label="Delta"
          value={`${data.delta_pct >= 0 ? "+" : ""}${data.delta_pct.toFixed(0)}%`}
        />
      </div>
    </section>
  );
}

function BrandDepthCard({
  data,
}: {
  data: BrandDepthSummary;
}): ReactElement {
  const isFocused =
    data.median_skus_per_brand >= 4 && data.singleton_pct < 30;
  const isFragmented = data.singleton_pct >= 50;
  // PR 2.5 (#244): assortment is a curve, not a one-direction push. The
  // merchandising dimension rewards 50+ brands; a focused boutique with
  // 25-30 brands at real depth is a defensible posture if velocity
  // supports it. Acknowledge the trade-off so the report doesn't
  // contradict itself between this panel and the merchandising score.
  const isFocusedNarrow = isFocused && data.brand_count < 30;
  const verdict = isFocusedNarrow
    ? "Focused - narrow and deep. Defensible if velocity supports it; the merchandising dimension rewards 50+ brands, so this is a curve trade-off, not a defect."
    : isFocused
      ? "Focused - narrow and deep, a good target for most stores."
      : isFragmented
        ? "Fragmented - many brands carry only 1 SKU. Consider depth over breadth."
        : "Mixed - some depth, some single-SKU brands.";
  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="extras-brand-depth"
      aria-label="Brand depth"
    >
      <div>
        <h3 className="text-base font-semibold text-text-primary">
          Brand depth
        </h3>
        <p className="text-sm text-text-secondary">{verdict}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <Stat
          label="Brands"
          value={data.brand_count.toLocaleString()}
        />
        <Stat
          label="Median SKUs / brand"
          value={data.median_skus_per_brand.toFixed(1)}
          sub={
            data.cohort_median_skus_per_brand !== undefined
              ? `cohort ${data.cohort_median_skus_per_brand.toFixed(1)}`
              : undefined
          }
        />
        <Stat
          label="Single-SKU brands"
          value={`${data.singleton_pct.toFixed(0)}%`}
          sub={
            data.cohort_singleton_pct !== undefined
              ? `cohort ${data.cohort_singleton_pct.toFixed(0)}%`
              : undefined
          }
        />
      </div>
    </section>
  );
}

function TierBandCoverageCard({
  baskets,
  cohortIsMultiState = false,
}: {
  baskets: TierBandBasket[];
  cohortIsMultiState?: boolean;
}): ReactElement | null {
  if (baskets.length === 0) return null;
  // Surface every non-healthy verdict so operators can also see the
  // "not carried" context rows alongside actionable findings.
  const concerning = baskets.filter((b) => b.verdict !== "healthy");
  if (concerning.length === 0) return null;
  return (
    <section
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="extras-tier-band-coverage"
      aria-label="Quality band coverage"
    >
      <div className="flex flex-col gap-2">
        <h3 className="text-base font-semibold text-text-primary">
          Quality band coverage
        </h3>
        <p className="text-sm text-text-secondary">
          For each common (category, size) basket we derive three reference
          price bands from the cohort. The mid tier captures roughly 55-65% of
          category unit volume on average, so a gap there usually hurts a
          basket worse than a gap at value or top. Treat these as buyer-side
          guidance, not a checklist - if your assortment is intentionally
          value-positioned or premium-positioned, leave it as-is.
        </p>
        {cohortIsMultiState ? (
          <p
            className="text-xs text-text-secondary"
            data-testid="tier-band-multi-state-caveat"
          >
            Bands derived from a multi-state cohort. Tier thresholds may not
            match your state&apos;s typical floor pricing.
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-3">
        {concerning.map((b) => {
          const isNotCarried = b.verdict === "not_carried";
          const verdictTone = isNotCarried
            ? "text-text-muted"
            : b.verdict === "missing_mid" || b.verdict === "missing_anchor"
              ? "text-warn"
              : "text-text-secondary";
          const verdictLabel = isNotCarried
            ? "Size class not carried"
            : b.verdict === "missing_mid"
              ? "No mid-tier SKUs"
              : b.verdict === "missing_anchor"
                ? "No premium anchor"
                : "Cluster of similar SKUs";
          // Only warn-flag a missing band when the home is operating in
          // OTHER bands of the same basket. A wholly-skipped size class
          // shouldn't paint every cell red - that's the #237 over-flag bug.
          const flagMissingBands = !isNotCarried;
          return (
            <div
              key={`${b.category}-${b.size_label}`}
              className={`flex flex-col gap-3 rounded-[var(--radius-card)] border p-4 ${
                isNotCarried
                  ? "border-border bg-bg-elevated/50 opacity-80"
                  : "border-border bg-bg"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={`text-sm font-medium ${
                    isNotCarried ? "text-text-secondary" : "text-text-primary"
                  }`}
                >
                  {CATEGORY_LABEL[b.category] ?? b.category} - {b.size_label}
                </span>
                <span
                  className={`text-xs uppercase tracking-wide ${verdictTone}`}
                >
                  {verdictLabel}
                </span>
              </div>
              {isNotCarried ? (
                <p className="text-xs text-text-secondary">
                  Your menu has no SKUs in this size class. Shown for context;
                  no action implied unless this is a recent gap.
                </p>
              ) : null}
              <div className="grid grid-cols-3 gap-2 text-xs">
                {(["value", "mid", "top"] as const).map((band) => {
                  const stats = b.bands[band];
                  const isMissing =
                    flagMissingBands && b.missing_bands.includes(band);
                  return (
                    <div
                      key={band}
                      className={`rounded-[var(--radius-card)] border p-2 ${
                        isMissing
                          ? "border-warn bg-warn/10"
                          : "border-border bg-bg-elevated"
                      }`}
                    >
                      <div className="text-text-muted uppercase tracking-wide">
                        {band}
                      </div>
                      <div className="text-sm tabular-nums text-text-primary">
                        {stats.home_skus} / {stats.cohort_skus}
                      </div>
                      <div className="text-text-secondary">
                        ~${(stats.centroid_cents / 100).toFixed(0)}
                      </div>
                    </div>
                  );
                })}
              </div>
              {b.indistinguishable_clusters.length > 0 ? (
                <div className="border-t border-border pt-2 text-xs text-text-secondary">
                  Cluster
                  {b.indistinguishable_clusters.length > 1 ? "s" : ""}:{" "}
                  {b.indistinguishable_clusters
                    .map(
                      (c) =>
                        `${c.sku_count} SKUs at $${(c.low_cents / 100).toFixed(0)}-$${(c.high_cents / 100).toFixed(0)} (${c.band})`,
                    )
                    .join(", ")}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-text-muted">
        Cells show: your SKUs / cohort SKUs in that band. Centroid is the
        cohort&apos;s median price for the band.
      </p>
    </section>
  );
}

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}): ReactElement {
  return (
    <div className="flex flex-col gap-1 rounded-[var(--radius-card)] border border-border bg-bg p-3">
      <span className="text-xs uppercase tracking-wide text-text-muted">
        {label}
      </span>
      <span className="text-lg font-semibold tabular-nums text-text-primary">
        {value}
      </span>
      {sub ? (
        <span className="text-xs text-text-secondary">{sub}</span>
      ) : null}
    </div>
  );
}

export function ExtrasPanel({
  extras,
  cohortIsMultiState = false,
}: ExtrasPanelProps): ReactElement | null {
  const thc = extras.thc_pricing_curve?.categories ?? [];
  const ladder = extras.price_ladder_gaps?.rows ?? [];
  const formatCov = extras.format_coverage;
  const inflated = extras.inflated_thc_outliers;
  const sku = extras.sku_count_posture as SkuCountPosture | undefined;
  const brandDepthData = extras.brand_depth as BrandDepthSummary | undefined;
  const tierBaskets = extras.tier_band_coverage?.baskets ?? [];

  const hasSkuPosture = sku && typeof sku.posture === "string";
  const hasBrandDepth =
    brandDepthData && typeof brandDepthData.median_skus_per_brand === "number";
  const hasTierConcern = tierBaskets.some((b) => b.verdict !== "healthy");

  const anything =
    thc.length > 0 ||
    ladder.length > 0 ||
    (formatCov && formatCov.formats.length > 0) ||
    (inflated && inflated.count > 0) ||
    hasSkuPosture ||
    hasBrandDepth ||
    hasTierConcern;
  if (!anything) return null;

  return (
    <div className="flex flex-col gap-6" data-testid="extras-panel">
      {hasSkuPosture && sku ? <SkuCountPostureCard data={sku} /> : null}
      {hasBrandDepth && brandDepthData ? (
        <BrandDepthCard data={brandDepthData} />
      ) : null}
      <TierBandCoverageCard
        baskets={tierBaskets}
        cohortIsMultiState={cohortIsMultiState}
      />
      <ThcPricingCurveCard rows={thc} />
      <PriceLadderCard rows={ladder} />
      {formatCov ? (
        <FormatCoverageCard
          rows={formatCov.formats}
          summary={formatCov.summary}
          gapCount={formatCov.gap_count}
        />
      ) : null}
      {inflated ? (
        <InflatedThcCard count={inflated.count} items={inflated.items} />
      ) : null}
    </div>
  );
}
