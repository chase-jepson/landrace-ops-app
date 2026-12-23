import type { ReactElement } from "react";
import { ActionPlan } from "@/components/compare/ActionPlan";
import { AssortmentCoverageView } from "@/components/compare/AssortmentCoverageView";
import { BrandConcentrationView } from "@/components/compare/BrandConcentrationView";
import { BrandShelfView } from "@/components/compare/BrandShelfView";
import { CalendarContextCallout } from "@/components/compare/CalendarContextCallout";
import { RetentionFramingCallout } from "@/components/compare/RetentionFramingCallout";
import { CategoryBreakdownTable } from "@/components/compare/CategoryBreakdownTable";
import { CohortDistribution } from "@/components/compare/CohortDistribution";
import { CohortStrengths } from "@/components/compare/CohortStrengths";
import { DimensionSection } from "@/components/compare/DimensionSection";
import { ExecutiveBriefing } from "@/components/compare/ExecutiveBriefing";
import { ExtrasPanel } from "@/components/compare/ExtrasPanel";
import { HeadlineInsights } from "@/components/compare/HeadlineInsights";
import { ImprovementCard } from "@/components/compare/ImprovementCard";
import { LeaderboardTable } from "@/components/compare/LeaderboardTable";
import { Methodology } from "@/components/compare/Methodology";
import { NearestRivalView } from "@/components/compare/NearestRivalView";
import { PricingExposure } from "@/components/compare/PricingExposure";
import { BrandAttributionCaveat } from "@/components/compare/BrandAttributionCaveat";
import { CutCandidatesView } from "@/components/compare/CutCandidatesView";
import { ScoreGauge } from "@/components/compare/ScoreGauge";
import { StateContextPanel } from "@/components/compare/StateContextPanel";
import { FederalTriggerPanel } from "@/components/compare/FederalTriggerPanel";
import { TabBar } from "@/components/compare/TabBar";
import { TopThreeCompare } from "@/components/compare/TopThreeCompare";
import { YourMoats } from "@/components/compare/YourMoats";
import { Badge } from "@/components/ui/badge";
import {
  formatScore,
  rankLabel,
  splitImprovementsByTier,
  isFreshnessUnknown,
  type DimensionKey,
  type DimensionResult,
  type ImprovementEntry,
  type PositioningChassis,
  type ReportPayload,
} from "@/lib/compare/report";
import {
  computeCohortMakeup,
  formatCohortMakeup,
} from "@/lib/compare/cohort-makeup";
import { computeProjection } from "@/lib/compare/projection";
import { PrintButton } from "./PrintButton";

// PR 3.2 (closes #152): the legacy single "Score breakdown" tab is split
// into 8 first-class dimension tabs (dim-breadth ... dim-polish), one per
// scoring dimension. Tabs sit between Leaderboard and Improvements and
// render in alphabetical order by short conceptual name so the web tab
// strip and the PDF page sequence (PR 3.3) read in the same order.
//
// PR 3.6 (refs #152): the legacy "By category", "Assortment", and
// "Brands" tabs are folded into the Breadth dim tab, since their content
// is conceptually a deeper view of catalog breadth and depth. Final
// strip is 11 tabs.
const TABS = [
  { id: "summary", label: "Summary" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "dim-breadth", label: "Breadth" },
  { id: "dim-compliance", label: "Compliance" },
  { id: "dim-content", label: "Content" },
  { id: "dim-freshness", label: "Freshness" },
  { id: "dim-merchandising", label: "Merchandising" },
  { id: "dim-metadata", label: "Metadata" },
  { id: "dim-pricing", label: "Pricing" },
  { id: "dim-polish", label: "Polish" },
  { id: "improvements", label: "Improvements" },
];

// Tab id -> verbose DimensionKey so the per-tab body can look up the
// matching DimensionResult on the report payload. The tab ids use short
// alphabetical labels (Breadth, Compliance, ...) for readability; the
// data layer keeps the historical verbose keys (catalog_breadth, ...)
// for back-compat with older payloads.
const TAB_ID_TO_DIM_KEY: Record<string, DimensionKey> = {
  "dim-breadth": "catalog_breadth",
  "dim-compliance": "compliance_signals",
  "dim-content": "content_quality",
  "dim-freshness": "freshness_activity",
  "dim-merchandising": "merchandising",
  "dim-metadata": "metadata_completeness",
  "dim-pricing": "pricing_competitiveness",
  "dim-polish": "polish_hygiene",
};

export interface PaidReportViewProps {
  report: ReportPayload;
  activeTab: string;
  /** Kept for back-compat with the page that mounts this view; the
   *  re-run flow now lives on the user's profile/reports table, not the
   *  report itself. Issue #55. */
  rerunPriceLabel?: string;
}

/**
 * PaidReportView, Surface 4.
 * Header + URL-driven TabBar + tab body.
 *
 * Iteration 5+6+10: rebuilt around six tabs that progressively answer
 * "where do I rank, why, and what should I do next?" The header carries
 * the headline ranking + "you vs cohort median" gauge so the operator
 * sees the value within five seconds of landing.
 */
export function PaidReportView({
  report,
  activeTab,
}: PaidReportViewProps): ReactElement {
  const homeProductCount = report.home_summary?.product_count ?? 0;
  // PR 2.5 (#213): anchor the headline "your menu vs cohort" stat on the
  // cohort MEDIAN, not the mean. A single MSO super-store with 1,000+
  // SKUs in the cohort skews the mean upward and makes the home menu
  // look smaller than it is vs a typical operator. We still expose the
  // mean below as a transparency stat.
  const cohortMedianProducts = report.cohort_summary?.median_product_count ?? 0;
  const cohortAvgProducts = report.cohort_summary?.avg_product_count ?? 0;
  const cohortBrandCount = report.cohort_summary?.unique_brand_count ?? 0;
  const avgBrandsPerStore = report.cohort_summary?.avg_brands_per_store ?? 0;
  const cohortSizeNumber = report.cohort_summary?.cohort_size ?? report.cohort_size ?? 0;
  // Iter 55: show top cohort score on the header gauge.
  const cohortTopScore = report.leaderboard.reduce(
    (max, row) => Math.max(max, row.overall_score ?? 0),
    0,
  );
  // PR 1.3 (#180, #183, #184): cross-state cohorts are deliberate (nearest
  // neighbors can sit across a state line) - the callout surfaces the mix
  // so scoring against an out-of-state competitor doesn't read as a bug.
  const cohortMakeup = computeCohortMakeup(
    report.leaderboard,
    report.home_store.state,
  );
  const cohortMakeupCopy = formatCohortMakeup(cohortMakeup);
  // PR 2.4 (#175): the Quality Band Coverage panel surfaces a one-line
  // caveat when the cohort spans multiple states, since the price band
  // thresholds are derived from the multi-state cohort distribution.
  const cohortIsMultiState = cohortMakeup.isMixed;
  // PR 4.1 (#156, #209): one-line market-maturity callout sourced from
  // api/services/market_tier.py. Suppressed when the home state is unmapped
  // (tier === "unknown") so we never put a misleading classification
  // on a market we have not characterized.
  const marketContext = report.market_context;
  const showMarketContext =
    !!marketContext &&
    marketContext.tier !== "unknown" &&
    !!marketContext.tier_label;

  // #262: stage-aware caveat. Fires for operators sitting in the bottom
  // third of their cohort OR carrying a sub-scale catalog vs the cohort
  // median. The action plan still renders - we just temper the "ranked
  // lift projection" framing because for early-stage / bottom-of-cohort
  // stores the right next 90 days is stabilizing three KPIs, not chasing a rank delta.
  const stageAwareCaveatFires = computeStageAwareCaveatFires({
    rank: report.rank,
    cohortSize: cohortSizeNumber,
    homeProductCount,
    cohortMedianProducts,
  });

  return (
    <div
      className="mx-auto flex max-w-6xl flex-col gap-10 px-6 py-10"
      data-testid="paid-report-view"
    >
      {/* PR 3.7 (refs #152) item #1: screen-only hero header. The PDF
         cover lives inside the `hidden print:flex` container further
         down the tree; without `print:hidden` here the on-screen
         "Competitive analysis / dispensary name / Verdict / ScoreGauge
         / KeyStats" block was leaking into PDF page 1, painting in
         front of the proper cover. Hidden in print mode to restore
         the clean cover. */}
      <header className="flex flex-col gap-4 print:hidden">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-xs uppercase tracking-wide text-text-secondary">
              Competitive analysis
            </p>
            <h1 className="text-2xl leading-8 font-semibold text-text-primary">
              {report.home_store.name}
            </h1>
            {showMarketContext && marketContext ? (
              <MaturityBadge tier={marketContext.tier} tierLabel={marketContext.tier_label} />
            ) : null}
            <p className="text-sm leading-6 text-text-secondary">
              {cohortSizeNumber > 0
                ? `How your ecommerce menu stacks up against the ${cohortSizeNumber} nearest dispensaries scoring the same data shoppers see.`
                : "How your ecommerce menu stacks up against your nearest dispensaries scoring the same data shoppers see."}
            </p>
            {cohortMakeupCopy ? (
              <p
                className="text-xs leading-5 text-text-secondary"
                data-testid="cohort-makeup"
              >
                {cohortMakeupCopy}
              </p>
            ) : null}
            {showMarketContext && marketContext ? (
              <MarketContextCallout
                state={report.home_store.state}
                tierLabel={marketContext.tier_label}
                pricingNote={marketContext.pricing_note}
              />
            ) : null}
          </div>
          <div className="shrink-0 print:hidden">
            <PrintButton
              runId={report.run_id}
              dispensaryName={report.home_store.name}
              generatedAt={report.created_at}
              pdfUrl={report.pdf_url ?? null}
            />
          </div>
        </div>
        <Verdict report={report} cohortSize={cohortSizeNumber} />
        {stageAwareCaveatFires ? <StageAwareCaveat /> : null}
        <ScoreGauge
          score={report.overall_score}
          cohortMedian={report.cohort_median}
          topPerformerScore={cohortTopScore > 0 ? cohortTopScore : undefined}
          size="display"
        />
        <KeyStats
          rank={report.rank}
          cohortSizeNumber={cohortSizeNumber}
          overallScore={report.overall_score}
          cohortMedian={report.cohort_median}
          homeProductCount={homeProductCount}
          cohortMedianProducts={cohortMedianProducts}
          cohortAvgProducts={cohortAvgProducts}
          cohortBrandCount={cohortBrandCount}
          avgBrandsPerStore={avgBrandsPerStore}
        />
      </header>

      {/* Sticky tab strip (#56) — pins below the app-shell topbar
         (h-14 = 3.5rem) so users keep the section nav visible while
         scrolling long tables. */}
      <div
        className="sticky top-14 z-[var(--z-sticky)] -mx-6 border-b border-border bg-bg-base/95 px-6 backdrop-blur supports-[backdrop-filter]:bg-bg-base/80 print:hidden"
        data-testid="sticky-tabbar"
      >
        <TabBar tabs={TABS} defaultTab="summary" />
      </div>

      {/* Screen view: tab-driven sections. */}
      <div className="print:hidden">
        {activeTab === "summary" ? (
          <SummaryTab report={report} cohortSize={cohortSizeNumber} />
        ) : null}
        {activeTab === "leaderboard" ? (
          report.leaderboard.length > 0 ? (
            <div className="flex flex-col gap-6">
              <TopThreeCompare
                leaderboard={report.leaderboard}
                homeName={report.home_store.name}
                homeScore={report.overall_score}
                homeProductCount={report.home_summary?.product_count}
              />
              <LeaderboardTable
                rows={report.leaderboard}
                homeRank={report.rank}
                homeSummary={report.home_summary}
              />
            </div>
          ) : (
            <p className="text-sm text-text-secondary">
              No competitors yet. Re-run if you&apos;ve moved or your cohort just opened up.
            </p>
          )
        ) : null}
        {/* PR 3.2 (closes #152): 8 first-class dimension tabs. Each
            renders the CohortStrengths recap (so the operator lands and
            immediately sees how this dim ranks vs the other 7) plus the
            single matching DimensionSection. The legacy stacked
            "Score breakdown" body is gone from the screen view; the PDF
            still stacks them under print:flex below until PR 3.3
            restructures the print path.

            PR 3.6 (refs #152): the Breadth tab also absorbs the legacy
            By-category / Assortment / Brands tabs since they are all
            facets of catalog breadth and depth. */}
        {TAB_ID_TO_DIM_KEY[activeTab] ? (
          <DimensionTabBody
            activeTab={activeTab}
            report={report}
            cohortSizeNumber={cohortSizeNumber}
          />
        ) : null}
        {activeTab === "improvements" ? (
          <div className="flex flex-col gap-6" data-testid="improvements-list">
            {report.improvements.length === 0 ? (
              <p className="text-sm text-text-secondary">
                You are at or above cohort top quartile on every dimension we
                measure. Re-run when your menu changes to refresh.
              </p>
            ) : (
              <>
                {(() => {
                  const tabSplit = splitImprovementsByTier(report.improvements);
                  return (
                    <>
                      <ActionPlan
                        improvements={tabSplit.action}
                        homeScore={report.overall_score}
                        leaderboard={report.leaderboard}
                        currentRank={report.rank}
                      />
                      <BackgroundHygieneSection items={tabSplit.hygiene} />
                    </>
                  );
                })()}
                <section className="flex flex-col gap-3">
                  <h3 className="text-base font-semibold leading-6 text-text-primary">
                    Full detail
                  </h3>
                  <div className="flex flex-col gap-4">
                    {report.improvements.map((imp, i) => (
                      <ImprovementCard
                        key={imp.id ?? `imp-${i}`}
                        entry={imp}
                        runId={report.run_id}
                        cardIndex={i}
                      />
                    ))}
                  </div>
                </section>
                {report.extras ? (
                  <section className="flex flex-col gap-3">
                    <h3 className="text-base font-semibold leading-6 text-text-primary">
                      Deeper signals
                    </h3>
                    <ExtrasPanel
                      extras={report.extras}
                      cohortIsMultiState={cohortIsMultiState}
                    />
                  </section>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* Print/PDF view: every section open, no tabs. Each top-level
         <PrintSection> starts on a new page (data-print-page-break) so
         readers get a real chapter break, not a mid-card split. The
         action plan and improvements sections render their own headers
         already, so we omit a wrapper title to avoid the double-stacked
         "90-day action plan" header. Issue #63. */}
      <div className="hidden print:flex print:flex-col print:gap-8">
        {/* PR 3.6 (refs #152): printed PDF order is now
            Cover -> Methodology (page 2) -> Table of Contents (page 3)
            -> Summary (absorbs former Cover detail + Executive Summary)
            -> Leaderboard -> 8 dim sections (alphabetical) ->
            Improvements detail -> (Deeper signals) -> Action Plan
            (last). The historical standalone Category breakdown /
            Brands / Executive Summary print sections are gone - their
            content moves into Summary or the dim sections so the
            printed PDF reads as a single linear narrative. */}
        <PrintSection>
          <PrintCover
            report={report}
            cohortSize={cohortSizeNumber}
            cohortMakeupCopy={cohortMakeupCopy}
            showMarketContext={showMarketContext}
          />
        </PrintSection>
        <PrintSection breakBefore>
          <section id="print-methodology" className="break-inside-avoid">
            <Methodology
              rubricVersion={report.rubric_version}
              cohortSize={cohortSizeNumber > 0 ? cohortSizeNumber : undefined}
              cohortFreshness={report.cohort_summary?.freshness}
              homeProductCount={report.home_summary?.product_count}
            />
          </section>
        </PrintSection>
        <PrintSection breakBefore>
          <PrintTableOfContents
            dimensions={report.dimensions}
            hasExtras={!!report.extras}
          />
        </PrintSection>
        <PrintSection id="print-summary" title="Summary" breakBefore>
          <SummaryTab
            report={report}
            cohortSize={cohortSizeNumber}
            forPrint
            cohortMakeupCopy={cohortMakeupCopy}
            showMarketContext={showMarketContext}
          />
        </PrintSection>
        <PrintSection id="print-leaderboard" title="Leaderboard" breakBefore>
          {report.leaderboard.length > 0 ? (
            <LeaderboardTable
              rows={report.leaderboard}
              homeRank={report.rank}
              homeSummary={report.home_summary}
            />
          ) : (
            <p className="text-sm text-text-secondary">No cohort.</p>
          )}
        </PrintSection>
        {/* PR 3.3 (refs #152): the legacy single "Score breakdown"
            PrintSection that stacked all 8 DimensionSections is split
            into 8 sibling PrintSections - one per dim. Each carries
            breakBefore so the dim starts on a fresh PDF page, matching
            PR 3.2's web tab strip order (Breadth, Compliance, Content,
            Freshness, Merchandising, Metadata, Pricing, Polish). The
            wrapper renders no title; the DimensionSection's own
            `<h2 id="dim-...">` is the page heading and the anchor PR
            3.4's printed ToC links to. */}
        {orderDimensionsForBreakdown(report.dimensions).map((d, i) => (
          <PrintSection
            // PR 3.5: drop the `as string` cast - DimensionKey extends
            // string and the index fallback is already a template
            // literal, so the expression already narrows to string for
            // React's key prop.
            key={d.key ?? d.dimension ?? `print-dim-${i}`}
            breakBefore
          >
            <DimensionSection
              dimension={d}
              improvements={report.improvements}
              cohortSize={cohortSizeNumber > 0 ? cohortSizeNumber : undefined}
              forPrint
            />
          </PrintSection>
        ))}
        <PrintSection
          id="print-improvements-detail"
          title="Improvements detail"
          breakBefore
        >
          <div className="flex flex-col gap-4">
            {report.improvements.map((imp, i) => (
              <ImprovementCard key={imp.id ?? `print-imp-${i}`} entry={imp} />
            ))}
          </div>
        </PrintSection>
        {report.extras ? (
          <PrintSection
            id="print-deeper-signals"
            title="Deeper signals"
            breakBefore
          >
            <ExtrasPanel
              extras={report.extras}
              cohortIsMultiState={cohortIsMultiState}
            />
          </PrintSection>
        ) : null}
        {/* PR 3.6: ActionPlan moves from "right after Executive
            Summary" to the very last section so the PDF closes on the
            concrete "what to do next" card instead of buried mid-doc.
            PR 5.4 (#257): the printed action plan only renders action-
            tier cards; background-hygiene cards render in a sibling
            section below so the closing page reads as the executive
            plan, not the +0.5pt noise. */}
        <PrintSection id="print-action-plan" breakBefore>
          {(() => {
            const printSplit = splitImprovementsByTier(report.improvements);
            return (
              <>
                <ActionPlan
                  improvements={printSplit.action}
                  homeScore={report.overall_score}
                  leaderboard={report.leaderboard}
                  currentRank={report.rank}
                />
                <BackgroundHygieneSection
                  items={printSplit.hygiene}
                  forPrint
                />
              </>
            );
          })()}
        </PrintSection>
      </div>

      {/* Iter Wave-4 (#118): Methodology renders only on the Summary tab
         in the web view. PDF still renders it once at the end as part of
         the PrintSection list above. */}
      {activeTab === "summary" ? (
        <div className="print:hidden">
          <Methodology
            rubricVersion={report.rubric_version}
            cohortSize={cohortSizeNumber > 0 ? cohortSizeNumber : undefined}
            cohortFreshness={report.cohort_summary?.freshness}
            homeProductCount={report.home_summary?.product_count}
          />
        </div>
      ) : null}

    </div>
  );
}

function Verdict({
  report,
  cohortSize,
}: {
  report: ReportPayload;
  /** PR 1.1: canonical cohort denominator from PaidReportView. 0 = unknown
   *  cohort size, suppress the denominator rather than rendering "of 0". */
  cohortSize: number;
}): ReactElement | null {
  if (!report.dimensions || report.dimensions.length === 0) return null;
  const overallMedian = report.cohort_median ?? 50;
  // Issue #268: "Strongest at X" should mean the dimension where the home
  // most outperforms the cohort, not the dimension with the highest absolute
  // score. Catalog breadth scoring 100 with cohort median 100 is a tie, not
  // leadership. Rank by per-dimension delta vs that dim's cohort median.
  const ranked = report.dimensions
    .filter((d) => !isFreshnessUnknown(d))
    .map((d) => {
      const score = (d.home_score ?? d.score ?? 0) as number;
      const dimMedian =
        typeof d.cohort_median === "number" ? d.cohort_median : overallMedian;
      return {
        key: (d.key ?? d.dimension) as string,
        score,
        delta: score - dimMedian,
        label:
          DIMENSION_LABELS_LOOKUP[
            (d.key ?? d.dimension) as keyof typeof DIMENSION_LABELS_LOOKUP
          ] ?? (d.dimension as string),
      };
    })
    .filter((d) => Number.isFinite(d.score));
  if (ranked.length === 0) return null;
  const strongest = [...ranked].sort((a, b) => b.delta - a.delta)[0];
  const weakest = [...ranked].sort((a, b) => a.delta - b.delta)[0];
  const rankPart =
    typeof report.rank === "number" && cohortSize > 0
      ? `You're #${report.rank} of ${cohortSize}.`
      : "Your menu was scored against your nearest dispensaries.";
  // PR 5.4 (#257): the verdict's "Recommended next" line must reference an
  // action-tier card, not whichever improvement happens to sort first
  // (background-hygiene cards with +0.5pt would otherwise lead the line).
  const { action: actionImprovementsVerdict } = splitImprovementsByTier(
    report.improvements,
  );
  const topImprovement = actionImprovementsVerdict[0] ?? report.improvements[0];
  // Issue #82: the prior copy stated a finding ("you're above market in 3
  // of 5 categories") under the "Top fix" label. The fix here pulls the
  // recommended action verbatim from the highest-priority improvement.
  return (
    <div
      className="rounded-[var(--radius-card)] border border-mint bg-mint-glow p-4"
      data-testid="verdict-card"
    >
      <p className="text-sm leading-6 text-text-primary">
        <strong className="text-mint">{rankPart}</strong> Strongest at{" "}
        <strong>{strongest.label.toLowerCase()}</strong>
        {weakest.delta < -5
          ? ` and weakest at ${weakest.label.toLowerCase()}.`
          : "."}{" "}
        {topImprovement
          ? `Recommended next: ${topImprovement.title ?? topImprovement.headline}${
              topImprovement.estimated_impact
                ? ` (+${topImprovement.estimated_impact.toFixed(1)} pts)`
                : ""
            }.`
          : "Re-run when this menu changes to refresh recommendations."}
      </p>
    </div>
  );
}

interface KeyStatsProps {
  rank: number | undefined;
  /** PR 1.1: single-sourced cohort denominator from the parent. */
  cohortSizeNumber: number;
  overallScore: number;
  cohortMedian: number | undefined;
  homeProductCount: number;
  cohortMedianProducts: number;
  cohortAvgProducts: number;
  cohortBrandCount: number;
  avgBrandsPerStore: number;
}

function KeyStats({
  rank,
  cohortSizeNumber,
  overallScore,
  cohortMedian,
  homeProductCount,
  cohortMedianProducts,
  cohortAvgProducts,
  cohortBrandCount,
  avgBrandsPerStore,
}: KeyStatsProps): ReactElement {
  const stats: Array<{ label: string; value: string; sub?: string }> = [];
  // PR 1.1: cohortSizeNumber is the single source of truth (prefers
  // cohort_summary.cohort_size, then report.cohort_size). Using it here
  // means the "Cohort rank" stat agrees with the cover, exec summary,
  // headline insights, and Summary "At a glance" panels.
  if (typeof rank === "number" && cohortSizeNumber > 0) {
    // PR 5.9 (#281): when home is below every competitor, rank
    // exceeds cohortSizeNumber. Don't render an impossible
    // "#10 of 9" - swap to a textual position.
    const isBelowAll = rank > cohortSizeNumber;
    stats.push({
      label: "Cohort rank",
      value: isBelowAll ? "Last" : `${rankLabel(rank)} of ${cohortSizeNumber}`,
      sub: isBelowAll
        ? `below all ${cohortSizeNumber} competitors`
        : rank === 1
          ? "Top of the market"
          : `${cohortSizeNumber - rank} stores ranked below`,
    });
  }
  if (cohortMedian && cohortMedian > 0) {
    const delta = overallScore - cohortMedian;
    stats.push({
      label: "Overall score",
      value: formatScore(overallScore),
      sub: `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} vs cohort median`,
    });
  }
  if (homeProductCount > 0) {
    // PR 2.5 (#213): prefer cohort median over mean for the "your menu vs
    // cohort" comparison. The mean is sensitive to MSO super-stores that
    // can carry 1,000+ SKUs and don't represent a typical operator. We
    // fall back to the mean only if the median is missing (older runs).
    const cohortBaseline = cohortMedianProducts || cohortAvgProducts;
    const cohortBaselineLabel = cohortMedianProducts ? "median" : "avg";
    stats.push({
      label: "Your menu",
      value: homeProductCount.toLocaleString(),
      sub: cohortBaseline
        ? `cohort ${cohortBaselineLabel} ${cohortBaseline.toLocaleString()}`
        : undefined,
    });
  }
  if (avgBrandsPerStore > 0) {
    stats.push({
      label: "Avg brands per cohort store",
      value: avgBrandsPerStore.toLocaleString(),
      sub: cohortBrandCount
        ? `${cohortBrandCount.toLocaleString()} unique brands across cohort`
        : undefined,
    });
  } else if (cohortBrandCount > 0) {
    stats.push({
      label: "Cohort brands",
      value: cohortBrandCount.toLocaleString(),
      sub:
        cohortSizeNumber > 0
          ? `across ${cohortSizeNumber} cohort menus`
          : undefined,
    });
  }
  if (stats.length === 0) {
    return (
      <p className="text-xs leading-5 text-text-secondary">
        Cohort comparison is warming up.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="key-stats">
      {stats.map((s) => (
        <div
          key={s.label}
          className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4"
        >
          <div className="text-xs leading-5 text-text-secondary">{s.label}</div>
          <div className="text-xl leading-7 font-semibold text-text-primary tabular-nums">
            {s.value}
          </div>
          {s.sub ? (
            <div className="text-xs leading-5 text-text-secondary">{s.sub}</div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function PrintSection({
  id,
  title,
  children,
  breakBefore = false,
}: {
  /** PR 3.4 (closes #151): optional anchor id so the printed Table of
   *  Contents can deep-link straight to a section's page. */
  id?: string;
  title?: string;
  children: React.ReactNode;
  /** PR 3.3 (refs #152): when true, the section forces a fresh PDF page
   *  at its top. Used by the 8 per-dim sections so each dim renders as
   *  its own chapter rather than sharing a page with the previous one.
   *  The historical default (false) preserves Chromium's natural
   *  auto-pagination + `break-inside-avoid` for sections that are short
   *  enough to share a page with their neighbors. */
  breakBefore?: boolean;
}): ReactElement {
  const className = breakBefore
    ? "break-before-page break-inside-avoid"
    : "break-inside-avoid";
  return (
    <section className={className} data-print-page-break id={id}>
      {title ? (
        <h2 className="mb-3 text-base leading-6 font-semibold text-text-primary">
          {title}
        </h2>
      ) : null}
      {children}
    </section>
  );
}

interface PrintCoverProps {
  report: ReportPayload;
  /** PR 1.1: canonical cohort denominator from PaidReportView. Kept for
   *  back-compat with the call site even though PR 3.6 stripped the
   *  cover down to brand + title + dispensary + date. The rank-of-N
   *  copy now lives inside the Summary section. */
  cohortSize: number;
  /** PR 1.3 (#180): kept for call-site back-compat. PR 3.6 moved this
   *  callout from the cover to Summary so the cover can stay clean. */
  cohortMakeupCopy: string | null;
  /** PR 4.1 (#156, #209): kept for call-site back-compat. PR 3.6 moved
   *  the market-context callout off the cover into Summary. */
  showMarketContext: boolean;
}

function PrintCover({
  report,
  cohortSize,
}: PrintCoverProps): ReactElement {
  // PR 3.6 (refs #152): the cover is stripped down to brand label + report
  // title + dispensary name + generated date. Rank/verdict/score/cohort
  // intro/cohort makeup/market context all moved to the Summary section
  // (which absorbs the former Executive Summary too). City/state lives
  // with the dispensary identity inside the report body, not in the
  // metadata block on the cover.
  const generated = report.created_at
    ? new Date(report.created_at).toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "";
  // PR 3.7 (refs #152) item #10: a small "vs N nearest competitors
  // within M mi" subtitle gives the cover one line of context so the
  // reader knows the comparison set before turning the page. Sourced
  // from the canonical cohort_summary.cohort_size + the leaderboard's
  // furthest-mile entry; suppressed when either is missing so we
  // never print "vs 0 nearest competitors within - mi".
  const maxMiles = report.leaderboard
    .map((r) => r.miles)
    .filter((m): m is number => typeof m === "number")
    .reduce((max, mi) => (mi > max ? mi : max), 0);
  const showCohortContext = cohortSize > 0 && maxMiles > 0;
  return (
    <section
      id="print-cover"
      // PR 3.8: drop the now-redundant `break-after-page`. The next
      // PrintSection (Methodology) already carries `breakBefore` so it
      // forces its own page break, and the global :not(:first-of-type)
      // rule makes sure the cover itself doesn't pick up an upstream
      // page break that pushes it off page 1.
      className="flex h-full flex-col items-center justify-center gap-8 py-24 text-center"
      data-testid="print-cover"
    >
      <span className="text-xs leading-5 uppercase tracking-[0.3em] text-mint">
        Landrace Ops
      </span>
      <span className="text-sm leading-6 uppercase tracking-wide text-text-secondary">
        Market Scan Analysis Report
      </span>
      <h1 className="text-4xl leading-tight font-semibold text-text-primary">
        {report.home_store.name}
      </h1>
      {showCohortContext ? (
        <span
          className="text-sm leading-6 text-text-secondary"
          data-testid="print-cover-cohort-context"
        >
          vs. {cohortSize} nearest competitors within {maxMiles.toFixed(1)} mi
        </span>
      ) : null}
      {generated ? (
        <span className="text-sm leading-6 text-text-secondary">
          Generated {generated}
        </span>
      ) : null}
    </section>
  );
}

/**
 * PrintSummaryHeadline (PR 3.6, refs #152): top-of-Summary block for
 * the printed PDF. Replaces the historical PrintCover detail block +
 * standalone PrintExecutiveSummary section.
 *
 * Renders, in order:
 *   - Verdict header (rank + score + cohort size sentence)
 *   - 3-stat row: overall score, cohort rank, projected after plan
 *   - 8-dimension intro paragraph
 *   - Cohort makeup copy (when present)
 *   - Market-context callout (when classified)
 *   - Top 3 recommended actions list with the same +pts pills the
 *     legacy exec summary used so a manager reading only this section
 *     gets the same takeaway
 *
 * The wrapping section keeps `data-testid="print-executive-summary"`
 * so existing tests that scope content assertions to that subtree
 * (cohort denominator, top-3 footnote, drift fixture) keep passing
 * after the merge.
 */
function PrintSummaryHeadline({
  report,
  cohortSize,
  cohortMakeupCopy,
  showMarketContext,
  benchNote,
  calendarContext,
}: {
  report: ReportPayload;
  cohortSize: number;
  cohortMakeupCopy: string | null;
  showMarketContext: boolean;
  /** PR 5.1d (#234): bench-absorption callout rendered below the
   *  Top 3 actions list. null when the action plan sits below the
   *  60-hour focused-work floor. */
  benchNote?: string | null;
  /** PR 5.5 (#254): buying-calendar context rendered above the Top 3
   *  actions block. null on legacy reports that predate the field. */
  calendarContext?: ReportPayload["calendar_context"];
}): ReactElement {
  // Verdict (formerly on cover) - same logic as the legacy PrintCover so
  // the rank/score sentence reads identically after the merge.
  const score = Math.round(report.overall_score);
  const rank = report.rank ?? 99;
  const totalInCohort = cohortSize;
  const isTop3 = rank <= 3;
  const isBottom3 = totalInCohort > 3 && rank >= totalInCohort - 2;
  let verdict: string;
  if (isTop3 && score >= 60) verdict = "Top-tier menu in your cohort";
  else if (isTop3) verdict = `Top ${rank} despite mid-band score - close the dim gaps below`;
  else if (score >= 70) verdict = "Top-tier menu in your cohort";
  else if (isBottom3) verdict = "Bottom of the cohort - fastest fixes inside";
  else if (score >= 50) verdict = "Mid-pack - clear paths to climb";
  else verdict = "Below median - fastest fixes inside";

  const median = Math.round(report.cohort_median ?? 0);
  // PR 5.4 (#257): only "action" tier cards compete for the executive top-3
  // sequence. Background-hygiene cards still render in the Action Plan tab
  // but they don't crowd the headline plan with +0.5pt items.
  const { action: actionImprovements } = splitImprovementsByTier(
    report.improvements,
  );
  // the Summary headline used to project
  // off the FULL improvements list while the action plan tile projected
  // off action-only. The two showed different lifts for the
  // same payload, because hygiene items were silently counted in one
  // place and not the other. Single canonical projection now uses the
  // action set so the promised lift matches what the operator is being
  // told to do.
  const projection = computeProjection(report.overall_score, actionImprovements);
  const top3 = [...actionImprovements]
    .sort((a, b) => (b.estimated_impact ?? 0) - (a.estimated_impact ?? 0))
    .slice(0, 3);
  const totalLift = projection.totalLift;
  const top3Lift = top3.reduce(
    (acc, imp) => acc + (imp.estimated_impact ?? 0),
    0,
  );
  const totalActionCount = actionImprovements.length;

  return (
    <section
      id="print-executive-summary"
      className="flex flex-col gap-5"
      data-testid="print-executive-summary"
    >
      <header className="flex flex-col gap-1">
        <span className="text-xs leading-5 uppercase tracking-wide text-text-secondary">
          Executive Summary
        </span>
        <span className="text-base leading-6 font-medium text-text-primary">
          {verdict}
        </span>
        <span className="text-sm leading-6 text-text-secondary">
          {/* PR 5.9 (#281): when home scores below every competitor
              (rank > totalInCohort), the "#N of M" string reads
              impossibly (e.g. "#10 of 9") because cohort_size counts
              competitors only. Reword for that edge case instead of
              showing math that can't be right. */}
          {totalInCohort > 0 && typeof report.rank === "number" && report.rank > totalInCohort
            ? `Below every one of the ${totalInCohort} cohort competitors within 10 miles.`
            : totalInCohort > 0
            ? `Ranked #${report.rank ?? "-"} of ${totalInCohort} cohort competitors within 10 miles.`
            : `Ranked #${report.rank ?? "-"} in your local cohort.`}
          {" "}
          Cohort median: {median}.
        </span>
      </header>
      <div className="grid grid-cols-3 gap-3">
        <ExecStat label="Overall score" value={`${score}`} sub={`Median ${median}`} />
        <ExecStat
          label="Cohort rank"
          value={
            typeof report.rank === "number" && report.rank > 0
              ? (totalInCohort > 0 && report.rank > totalInCohort
                  ? "Last"
                  : `#${report.rank}`)
              : "-"
          }
          sub={
            totalInCohort > 0
              ? (typeof report.rank === "number" && report.rank > totalInCohort
                  ? `below all ${totalInCohort} competitors`
                  : `of ${totalInCohort} stores`)
              : ""
          }
        />
        <ExecStat
          label="Projected after plan"
          value={`${projection.projectedScoreRounded}`}
          sub={totalLift > 0 ? `+${totalLift.toFixed(1)} pts` : "Already strong"}
        />
      </div>
      <p className="text-sm leading-6 text-text-secondary">
        {totalInCohort > 0
          ? `This report compares your published menu against ${totalInCohort} nearby dispensaries on 8 dimensions of menu quality (metadata, content, pricing, polish, breadth, menu sync, merchandising, disclosure hygiene). The action plan inside sequences the highest-leverage fixes by impact-per-effort.`
          : "This report compares your published menu against your nearest dispensaries on 8 dimensions of menu quality (metadata, content, pricing, polish, breadth, menu sync, merchandising, disclosure hygiene). The action plan inside sequences the highest-leverage fixes by impact-per-effort."}
      </p>
      {cohortMakeupCopy ? (
        <p className="text-xs leading-5 text-text-secondary">
          {cohortMakeupCopy}
        </p>
      ) : null}
      {showMarketContext && report.market_context ? (
        <MarketContextCallout
          state={report.home_store.state}
          tierLabel={report.market_context.tier_label}
          pricingNote={report.market_context.pricing_note}
        />
      ) : null}
      <div className="flex flex-col gap-2">
        {/* PR 5.5 (#254): calendar context callout sits above the
           Top 3 list. Non-prescriptive - surfaces the operator's
           buying-calendar position without re-ordering cards. */}
        <CalendarContextCallout context={calendarContext} forPrint />
        <h3 className="text-sm leading-6 font-semibold text-text-primary">
          Top 3 recommended actions
        </h3>
        <ol className="flex flex-col gap-2 text-sm leading-6">
          {top3.length === 0 ? (
            <li className="text-text-secondary">No improvements flagged - menu is healthy.</li>
          ) : (
            top3.map((imp, i) => (
              <li
                key={imp.id ?? `exec-${i}`}
                className="flex items-start justify-between gap-3 border-b border-border pb-2 last:border-b-0"
              >
                <div className="flex flex-col">
                  <span className="font-medium text-text-primary">
                    {i + 1}. {imp.title ?? imp.headline ?? "Improvement"}
                  </span>
                  {imp.action ? (
                    <span className="text-text-secondary">{imp.action}</span>
                  ) : null}
                </div>
                {typeof imp.estimated_impact === "number" && imp.estimated_impact > 0 ? (
                  <span className="shrink-0 rounded-[var(--radius-pill)] bg-mint-soft px-2 py-0.5 text-xs leading-5 text-mint tabular-nums">
                    +{imp.estimated_impact.toFixed(1)} pts
                  </span>
                ) : null}
              </li>
            ))
          )}
        </ol>
        {totalActionCount > 3 && totalLift > top3Lift ? (
          <p
            className="text-xs leading-5 text-text-secondary"
            data-testid="exec-summary-top3-footnote"
          >
            Showing top 3 by impact (worth +{top3Lift.toFixed(1)} pts).
            Full action plan covers {totalActionCount} items totaling +{totalLift.toFixed(1)} pts.
          </p>
        ) : null}
        {benchNote ? <BenchAbsorptionCallout note={benchNote} /> : null}
        {/* PR 5.3 (#227): retention/LTV framing under the action plan
           top-3 so the operator reads the report as a retention-lift
           move, not just a comparison-shopper fix. Gated on >= 3
           actions inside the component so a thin plan doesn't carry
           the heavy framing. */}
        <RetentionFramingCallout
          actionCount={report.improvements.length}
          forPrint
        />
      </div>
    </section>
  );
}

interface PrintTableOfContentsProps {
  /** PR 3.4 (closes #151): the 8 dim entries are derived from the live
   *  report payload so the ToC labels track whatever the rubric exposes
   *  rather than a hand-curated string list that drifts. */
  dimensions: ReadonlyArray<DimensionResult>;
  /** PR 3.4 (closes #151): the optional "Deeper signals" entry only
   *  renders when report.extras is present, mirroring the PrintSection
   *  in the print container. */
  hasExtras: boolean;
}

interface PrintTocEntry {
  label: string;
  href: string;
}

/** PR 3.4 defensive sweep (load-bearing em-dash rule): scrub any em-
 *  dash or en-dash that sneaks in from a backend-provided dim label so
 *  the printed ToC never renders one. */
function stripDashes(value: string): string {
  return value.replace(/[—–]/g, "-");
}

// PR 3.7 (refs #152): the historical PR 3.4 `toTitleCase` helper is
// gone. DIMENSION_LABELS in `lib/compare/report.ts` are now canonical
// Title Case at the source, so the ToC no longer needs to re-case
// labels at render time. Only `stripDashes` runs as a defensive
// scrub for backend payloads that might still carry an em/en-dash.

/**
 * PrintTableOfContents (#93, PR 3.4 #151): the printed PDF ToC. Entries
 * are clickable anchor links - browsers and Chromium honor
 * `<a href="#anchor">` inside printed PDFs, so the printed ToC behaves
 * like a hyperlinked index when readers open the PDF in a viewer.
 *
 * Page numbers are intentionally omitted - they vary by Chromium's
 * @page break decisions and would need a paginated print engine
 * (Prince, Vivliostyle) to compute reliably. The ToC's value is
 * signposting, not exact-page navigation.
 */
function PrintTableOfContents({
  dimensions,
  hasExtras,
}: PrintTableOfContentsProps): ReactElement {
  // Set of known canonical labels (lowercased) so we can detect when
  // the backend echoes an older lowercase/sentence-case variant (e.g.
  // "Disclosure hygiene", "Catalog breadth") and replace it with the
  // canonical Title Case. Backend labels that go beyond the canonical
  // (e.g. "Merchandising - promo health" with an extra suffix) are
  // preserved as-is so PR 3.4's defensive em/en-dash scrub still runs.
  const canonicalLabels = new Set<string>(
    Object.values(DIMENSION_LABELS_LOOKUP).map((v) => v.toLowerCase()),
  );
  const dimEntries: PrintTocEntry[] = orderDimensionsForBreakdown([
    ...dimensions,
  ]).map((d) => {
    const key = (d.key ?? d.dimension ?? "") as string;
    const canonical = DIMENSION_LABELS_LOOKUP[key];
    const supplied = d.label && d.label.length > 0 ? d.label : "";
    // PR 3.7 (refs #152): when the supplied label is just a casing
    // variant of the canonical label, prefer the canonical so the ToC
    // reads consistently. When the supplied label has extra detail
    // beyond the canonical, keep it (after the em-dash scrub) so
    // operators don't lose the suffix.
    const suppliedIsCanonicalCasing =
      supplied.length > 0 && canonicalLabels.has(supplied.toLowerCase());
    const rawLabel = canonical && (supplied.length === 0 || suppliedIsCanonicalCasing)
      ? canonical
      : supplied.length > 0
        ? supplied
        : key.replace(/_/g, " ");
    return {
      label: stripDashes(rawLabel),
      href: `#dim-${key}`,
    };
  });
  // PR 3.6 (refs #152): Final ToC order matches the print container:
  // Cover -> Methodology -> Summary (absorbs Executive Summary) ->
  // Leaderboard -> 8 dims (alphabetical) -> Improvements Detail ->
  // (Deeper Signals) -> Action Plan. The Cover entry is intentionally
  // kept so a reader scanning the printed ToC sees the full document
  // shape including page 1; the ToC itself is not self-referenced.
  const items: PrintTocEntry[] = [
    { label: "Cover", href: "#print-cover" },
    { label: "Methodology", href: "#print-methodology" },
    { label: "Summary", href: "#print-summary" },
    { label: "Leaderboard", href: "#print-leaderboard" },
    ...dimEntries,
    { label: "Improvements Detail", href: "#print-improvements-detail" },
    ...(hasExtras
      ? [{ label: "Deeper Signals", href: "#print-deeper-signals" }]
      : []),
    { label: "Action Plan", href: "#print-action-plan" },
  ];
  return (
    <section className="flex flex-col gap-4" data-testid="print-toc">
      <h2 className="text-base font-semibold leading-6 text-text-primary">
        Contents
      </h2>
      <ol className="flex flex-col gap-1 text-sm leading-6 text-text-primary">
        {items.map((item, i) => (
          <li
            key={item.href}
            className="flex items-baseline justify-between gap-2 border-b border-border pb-1"
          >
            <span>
              <span className="mr-2 text-text-secondary tabular-nums">
                {String(i + 1).padStart(2, "0")}
              </span>
              <a
                href={item.href}
                className="text-text-primary no-underline hover:underline"
              >
                {/* PR 3.5: stripDashes is already applied at entry-build
                    time above for dim labels, and the static labels are
                    em-dash-free by hand. The render-time call was a
                    redundant no-op so it's dropped here. */}
                {item.label}
              </a>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ExecStat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}): ReactElement {
  return (
    <div className="flex flex-col gap-1 rounded-[var(--radius-card)] border border-border p-3">
      <span className="text-xs uppercase tracking-wide text-text-secondary">
        {label}
      </span>
      <span className="text-2xl leading-7 font-semibold tabular-nums text-text-primary">
        {value}
      </span>
      <span className="text-xs leading-5 text-text-secondary">{sub}</span>
    </div>
  );
}

interface SummaryTabProps {
  report: ReportPayload;
  /** When true, omit the on-screen-only callout pointing at the
   *  Improvements tab - the print path already includes a dedicated
   *  Improvements section. Issue #64.
   *
   *  PR 3.6 (refs #152): when true, also prepend the headline block
   *  (rank/verdict/score/cohort makeup/market context) and the
   *  executive recap (top 3 actions + projected lift) that used to
   *  live on the standalone PrintCover and PrintExecutiveSummary
   *  sections. After this PR the printed PDF has exactly one Summary
   *  section that absorbs both. */
  forPrint?: boolean;
  /** PR 1.1: canonical cohort denominator from PaidReportView. 0 = unknown
   *  cohort size, suppress the denominator rather than rendering "of 0". */
  cohortSize: number;
  /** PR 3.6: one-line state-mix summary, only used in the forPrint
   *  branch where Summary absorbs the former cover content. */
  cohortMakeupCopy?: string | null;
  /** PR 3.6: market-context flag, only used in the forPrint branch
   *  where Summary absorbs the former cover callout. */
  showMarketContext?: boolean;
}

function SummaryTab({
  report,
  forPrint = false,
  cohortSize,
  cohortMakeupCopy = null,
  showMarketContext = false,
}: SummaryTabProps): ReactElement {
  const top3 = report.leaderboard.slice(0, 3);
  const cohortSummary = report.cohort_summary;
  const homeSummary = report.home_summary;
  const top3Lines = top3.map((row) => {
    const parts: string[] = [];
    parts.push(row.name);
    if (typeof row.miles === "number") parts.push(`${row.miles.toFixed(1)} mi`);
    if (typeof row.overall_score === "number")
      parts.push(`score ${formatScore(row.overall_score)}`);
    if (row.product_count) parts.push(`${row.product_count.toLocaleString()} SKUs`);
    return parts.join(" - ");
  });
  // PR 5.4 (#257): the Summary action-plan callout points at the top
  // executive recommendation - sub-1pt background-hygiene cards do not
  // belong here.
  const { action: actionImprovementsSummary } = splitImprovementsByTier(
    report.improvements,
  );
  const topImprovement =
    actionImprovementsSummary[0] ?? report.improvements[0];
  // PR 1.2 (#220, #233): single-source via computeProjection so the
  // ActionPlanCallout's "+X.X pts" copy matches the action plan tile,
  // the executive summary, and the cover.
  // projection MUST be over the action subset,
  // not the full improvements list - the action plan tile and the
  // headline disagreed by ~1.5pt on the same payload before this fix.
  const totalLift = computeProjection(
    report.overall_score,
    actionImprovementsSummary,
  ).totalLift;
  const headlineInsights = report.headline_insights ?? [];
  // PR 5.1d (#219, #234): chassis classification + bench-absorption note.
  // Both are optional on legacy runs - render only when the backend has
  // populated them.
  const chassis = isPositioningChassisPopulated(report.positioning_chassis)
    ? report.positioning_chassis
    : null;
  const benchNote =
    typeof report.bench_absorption_note === "string" &&
    report.bench_absorption_note.length > 0
      ? report.bench_absorption_note
      : null;
  return (
    <div className="flex flex-col gap-6">
      {forPrint ? (
        <PrintSummaryHeadline
          report={report}
          cohortSize={cohortSize}
          cohortMakeupCopy={cohortMakeupCopy}
          showMarketContext={showMarketContext}
          benchNote={benchNote}
          calendarContext={report.calendar_context}
        />
      ) : null}
      {chassis ? <PositioningChassisSection chassis={chassis} /> : null}
      <ExecutiveBriefing
        homeName={report.home_store.name}
        homeScore={report.overall_score}
        cohortMedian={report.cohort_median}
        rank={report.rank}
        cohortSize={cohortSize > 0 ? cohortSize : undefined}
        dimensions={report.dimensions}
        improvements={report.improvements}
      />
      {headlineInsights.length > 0 ? (
        <HeadlineInsights insights={headlineInsights} />
      ) : null}
      <CohortDistribution
        homeScore={report.overall_score}
        homeName={report.home_store.name}
        leaderboard={report.leaderboard}
      />
      <YourMoats
        home={report.home_summary}
        cohort={report.cohort_summary}
        leaderboard={report.leaderboard}
      />
      <NearestRivalView
        home={report.home_summary}
        homeName={report.home_store.name}
        homeScore={report.overall_score}
        leaderboard={report.leaderboard}
      />
      <section className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6">
        <h2 className="text-base leading-6 font-semibold text-text-primary">
          What we found
        </h2>
        <ul className="mt-3 flex flex-col gap-2 text-sm leading-6 text-text-primary">
          {/*
            Issue #324: previously this line said 'N products against a
            cohort median of M' while the deeper-signals panel said
            'within 25% = healthy size'. Two contradictory framings, same
            report. Pin the framing to the sku_count_posture panel's
            message so 'What we found', 'Deeper Signals', and the
            improvement-card copy all say the same thing. Falls back to
            a neutral count statement on legacy payloads without the
            posture block.
          */}
          <li>
            {report.extras?.sku_count_posture?.message ?? (
              <>
                Your menu carries{" "}
                <strong>{(homeSummary?.product_count ?? 0).toLocaleString()}</strong>{" "}
                products against a cohort median of{" "}
                <strong>
                  {(
                    cohortSummary?.median_product_count ??
                    cohortSummary?.avg_product_count ??
                    0
                  ).toLocaleString()}
                </strong>
                .
              </>
            )}
          </li>
          {topImprovement ? (
            <li>
              Largest opportunity:{" "}
              <strong>{topImprovement.title ?? topImprovement.headline}</strong>
              {topImprovement.estimated_impact
                ? ` (+${topImprovement.estimated_impact.toFixed(1)} pts projected)`
                : ""}
              .
            </li>
          ) : null}
          <li>
            Three closest scored competitors:{" "}
            {top3Lines.length > 0 ? top3Lines.join("; ") : "warming up."}
          </li>
        </ul>
      </section>
      <CohortOverview leaderboard={report.leaderboard} />
      <WinLoseDimensions report={report} />
      {/*
        Issue #306: state-resolved regulatory context. Sits between
        the win/lose grid and the calendar callout so the operator
        reads "here is your actual regulator + tax stack" before any
        action-plan timing call. Renders nothing on legacy reports
        or for states we haven't seeded yet.
      */}
      <StateContextPanel
        context={report.state_context}
        forPrint={forPrint}
      />
      {/*
        Issue #307: federal-trigger context block. Sits directly below
        the state-context block so the operator reads "your regulator
        and tax stack" followed by "the next federal events on your
        horizon" in a single sweep, then drops into calendar context.
        Renders nothing when the editorial event list is exhausted.
      */}
      <FederalTriggerPanel
        context={report.federal_trigger_context}
        forPrint={forPrint}
      />
      {!forPrint && report.calendar_context ? (
        // PR 5.5 (#254): calendar context callout sits above the
        // action plan callout so the operator reads the timing
        // context before the top-3 recommendations.
        <CalendarContextCallout context={report.calendar_context} />
      ) : null}
      {!forPrint && topImprovement ? (
        <ActionPlanCallout
          topAction={topImprovement.title ?? topImprovement.headline ?? "See action plan"}
          topActionLift={topImprovement.estimated_impact}
          totalLift={totalLift}
          actionCount={report.improvements.length}
        />
      ) : null}
      {!forPrint && benchNote ? (
        <BenchAbsorptionCallout note={benchNote} />
      ) : null}
      {!forPrint ? (
        <RetentionFramingCallout actionCount={report.improvements.length} />
      ) : null}
    </div>
  );
}

/**
 * PR 5.1d (#219): "Your positioning chassis" section. Surfaces the
 * archetype classification ABOVE the at-a-glance panels so the operator
 * sees the lens the rest of the report uses to frame recommendations.
 *
 * Empty object on legacy runs is treated as "not classified" - the
 * caller skips this section entirely instead of rendering a blank
 * panel.
 */
function PositioningChassisSection({
  chassis,
}: {
  chassis: PositioningChassis;
}): ReactElement {
  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="positioning-chassis"
    >
      <header className="flex flex-col gap-1">
        <span className="text-xs leading-5 uppercase tracking-wide text-text-secondary">
          Your positioning chassis
        </span>
        <h2 className="text-base leading-6 font-semibold text-text-primary">
          {chassis.label}
        </h2>
        {/*
          Issue #317: format chassis sits under the positioning label so
          the operator reads both lenses in one glance. The two stack -
          a Premium store can be Flower-led, a Value/Volume can be
          Vape-led, etc. Renders nothing on legacy payloads that predate
          the field.
        */}
        {chassis.format_chassis ? (
          <p
            className="text-xs leading-5 text-text-secondary"
            data-testid="positioning-format-chassis"
          >
            Format: <span className="text-text-primary">{chassis.format_chassis.label}</span>
            {chassis.format_chassis.leading_category &&
            chassis.format_chassis.leading_share_pct > 0 ? (
              <>
                {" "}
                ({Math.round(chassis.format_chassis.leading_share_pct)}% of SKUs in{" "}
                {chassis.format_chassis.leading_category})
              </>
            ) : null}
            .
          </p>
        ) : null}
      </header>
      <p className="text-sm leading-6 text-text-primary">{chassis.rationale}</p>
      {chassis.defensive_moats && chassis.defensive_moats.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs leading-5 font-medium uppercase tracking-wide text-text-secondary">
            Your moats
          </span>
          <ul className="flex flex-col gap-1 text-sm leading-6 text-text-primary">
            {chassis.defensive_moats.map((moat, i) => (
              <li key={`moat-${i}`} className="flex items-start gap-2">
                <span className="text-mint" aria-hidden>
                  -
                </span>
                <span>{moat}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/**
 * PR 5.1d (#234): bench-absorption callout. Rendered below the action
 * plan callout on screen and inside the printed Top 3 block. Copy
 * comes from the backend so threshold logic stays in one place.
 */
/**
 * PR 5.4 (#257): "Background hygiene" subsection renders sub-1pt
 * improvement cards (and other low-impact severity-medium cards) so
 * they ship with the report but don't crowd the headline action plan.
 * Returns null when there are no hygiene items so a healthy menu does
 * not display an empty section. Mirrors the visual weight of the
 * Now/Next/Later buckets without their projection callout.
 */
function BackgroundHygieneSection({
  items,
  forPrint = false,
}: {
  items: ImprovementEntry[];
  forPrint?: boolean;
}): ReactElement | null {
  if (items.length === 0) return null;
  return (
    <section
      className="flex flex-col gap-3"
      data-testid="background-hygiene"
      aria-label="Background hygiene"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          Background hygiene
        </h3>
        <p className="text-xs leading-5 text-text-secondary">
          Sub-1pt maintenance items. Ship them when the headline action
          plan is in motion - they protect your score as you scale, not
          a place to spend executive bandwidth this quarter.
        </p>
      </header>
      <div
        className={`flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4 ${
          forPrint ? "break-inside-avoid" : ""
        }`}
      >
        <ol className="flex flex-col gap-3">
          {items.map((imp, i) => (
            <li
              key={imp.id ?? `${imp.dimension ?? "x"}-hygiene-${i}`}
              className="flex flex-col gap-1 border-t border-border pt-3 first:border-t-0 first:pt-0 break-inside-avoid"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-medium leading-6 text-text-primary">
                  {imp.title ?? imp.headline ?? "Background item"}
                </span>
                {typeof imp.estimated_impact === "number" &&
                imp.estimated_impact > 0 ? (
                  <span className="shrink-0 rounded-[var(--radius-pill)] bg-bg px-2 py-0.5 text-xs leading-5 text-text-secondary tabular-nums">
                    +{imp.estimated_impact.toFixed(1)} pts
                  </span>
                ) : null}
              </div>
              {imp.action ? (
                <p className="text-xs leading-5 text-text-secondary">
                  {imp.action}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function BenchAbsorptionCallout({ note }: { note: string }): ReactElement {
  return (
    <section
      className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4"
      data-testid="bench-absorption-callout"
    >
      <span className="text-xs leading-5 uppercase tracking-wide text-text-secondary">
        Workload reality check
      </span>
      <p className="text-sm leading-6 text-text-primary">{note}</p>
    </section>
  );
}

function isPositioningChassisPopulated(
  value: unknown,
): value is PositioningChassis {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.chassis === "string" &&
    typeof obj.label === "string" &&
    typeof obj.rationale === "string"
  );
}

interface ActionPlanCalloutProps {
  topAction: string;
  topActionLift?: number;
  totalLift: number;
  actionCount: number;
}

/**
 * Single CTA card on Summary that points to the Improvements tab. The
 * full action plan lives under Improvements; duplicating the top three
 * here on Summary made the report read longer than it needed to be.
 * Issue #64.
 */
function ActionPlanCallout({
  topAction,
  topActionLift,
  totalLift,
  actionCount,
}: ActionPlanCalloutProps): ReactElement {
  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-mint-glow bg-mint-soft p-6"
      data-testid="action-plan-callout"
    >
      <header className="flex flex-col gap-1">
        <span className="text-xs leading-5 uppercase tracking-wide text-mint">
          Action plan
        </span>
        <h2 className="text-base leading-6 font-semibold text-text-primary">
          Top recommended action: {topAction}
          {typeof topActionLift === "number" && topActionLift > 0
            ? ` (+${topActionLift.toFixed(1)} pts)`
            : ""}
        </h2>
      </header>
      <p className="text-sm leading-6 text-text-primary">
        {actionCount} prioritized recommendations. Closing every gap projects an
        additional <strong>+{totalLift.toFixed(1)} pts</strong> on the overall
        score.
      </p>
      <a
        href="?tab=improvements"
        className="inline-flex w-fit items-center gap-2 rounded-[var(--radius-input)] border border-mint-glow bg-bg-base px-4 py-2 text-sm font-medium text-mint hover:shadow-[var(--shadow-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
      >
        View our recommended improvements
      </a>
    </section>
  );
}

function WinLoseDimensions({
  report,
}: {
  report: ReportPayload;
}): ReactElement | null {
  if (!report.dimensions || report.dimensions.length === 0) return null;
  // Issue #69: each row's delta is the home score minus the PER-DIMENSION
  // cohort median, not the overall report-level median. The previous code
  // compared per-dim scores to the overall median, which made "you're at
  // parity on breadth" read as "+19" because the overall median was 59
  // across all dims while breadth's home + cohort were both ~78. Match
  // the DimensionCard's gauge so the same number shows in both places.
  const overallMedian = report.cohort_median ?? 50;
  const ranked = report.dimensions
    .filter((d) => !isFreshnessUnknown(d))
    .map((d) => {
      const score = (d.home_score ?? d.score ?? 0) as number;
      const dimMedian =
        typeof d.cohort_median === "number" ? d.cohort_median : overallMedian;
      return {
        key: (d.key ?? d.dimension) as string,
        label:
          (d.label as string | undefined) ??
          (DIMENSION_LABELS_LOOKUP[
            (d.key ?? d.dimension) as keyof typeof DIMENSION_LABELS_LOOKUP
          ] ??
            (d.dimension as string)),
        score,
        delta: score - dimMedian,
      };
    })
    .filter((d) => Number.isFinite(d.score));
  // Issue #296: dimensions that have an active improvement card with
  // severity >= medium contradict 'Where you win' headlines. A store's
  // Content Quality can be far above the cohort while a 'Write product
  // descriptions' card sits in the action plan; that
  // contradiction breaks operator trust in the report. Gate the wins
  // list on the absence of a medium-or-higher card per dimension.
  // Same gate applies to losses so dimensions with no active card
  // don't show up there either - if the action plan has no rec for it,
  // it's not a loss worth surfacing.
  const dimsWithActiveCards = new Set<string>();
  for (const imp of report.improvements ?? []) {
    if (!imp.dimension) continue;
    if (imp.severity === "high" || imp.severity === "medium") {
      dimsWithActiveCards.add(imp.dimension as string);
    }
  }
  // PR 3.7 (refs #152) item #7: only positive deltas qualify as wins
  // and only negative deltas qualify as losses. Items at parity
  // (delta == 0) are omitted from both columns - the prior code was
  // listing "+0.0" items in "Where you lose" which read as a loss
  // when the home was tied with the cohort.
  const wins = [...ranked]
    // Issue #296: drop dimensions with an active card. Whatever the
    // delta says, the action plan thinks this dimension needs work.
    .filter((d) => d.delta > 0 && !dimsWithActiveCards.has(d.key))
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 3);
  const loses = [...ranked]
    // Issue #296: a loss without a card isn't actionable; gate the
    // list on the action-plan signal so the FE never surfaces a
    // dimension we don't have a recommendation for.
    .filter((d) => d.delta < 0 && dimsWithActiveCards.has(d.key))
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 3);
  return (
    <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6">
        <h3 className="text-sm font-semibold text-text-primary">
          Where you win
        </h3>
        <ul className="mt-3 flex flex-col gap-2 text-sm leading-6">
          {wins.length === 0 ? (
            <li className="text-text-secondary">
              No dimension is meaningfully ahead of the cohort yet.
            </li>
          ) : (
            wins.map((w) => (
              <li
                key={w.key}
                className="flex items-center justify-between text-text-primary"
              >
                <span>{w.label}</span>
                <span className="text-mint tabular-nums">
                  +{w.delta.toFixed(1)}
                </span>
              </li>
            ))
          )}
        </ul>
      </div>
      <div className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6">
        <h3 className="text-sm font-semibold text-text-primary">
          Where you lose
        </h3>
        <ul className="mt-3 flex flex-col gap-2 text-sm leading-6">
          {loses.length === 0 ? (
            <li className="text-text-secondary">
              No dimension trails the cohort. You are at or above median
              everywhere.
            </li>
          ) : (
            loses.map((l) => (
              <li
                key={l.key}
                className="flex items-center justify-between text-text-primary"
              >
                <span>{l.label}</span>
                <span className="text-text-secondary tabular-nums">
                  {l.delta.toFixed(1)}
                </span>
              </li>
            ))
          )}
        </ul>
      </div>
    </section>
  );
}

/**
 * PR 3.2 (closes #152): per-dim tab body. Renders the CohortStrengths
 * "you vs cohort across dims" recap above the single matching
 * DimensionSection. Falls back to a friendly empty state when the
 * dimension isn't on the payload (legacy runs that predate the dim or
 * a backend regression that drops one).
 *
 * PR 3.6 (refs #152): when activeTab === "dim-breadth", the body also
 * renders the legacy By-category / Assortment / Brands content below
 * the DimensionSection so all three previously-orphaned tabs collapse
 * into a single deep view of catalog breadth and depth.
 */
function DimensionTabBody({
  activeTab,
  report,
  cohortSizeNumber,
}: {
  activeTab: string;
  report: ReportPayload;
  /** PR 1.1: canonical cohort denominator from PaidReportView. */
  cohortSizeNumber: number;
}): ReactElement {
  const dimKey = TAB_ID_TO_DIM_KEY[activeTab];
  const dim = report.dimensions.find(
    (d) => (d.key ?? d.dimension) === dimKey,
  );
  const isBreadth = activeTab === "dim-breadth";
  return (
    <div className="flex flex-col gap-6">
      <CohortStrengths dimensions={report.dimensions} />
      {dim ? (
        <DimensionSection
          dimension={dim}
          improvements={report.improvements}
          cohortSize={cohortSizeNumber > 0 ? cohortSizeNumber : undefined}
        />
      ) : (
        <p className="text-sm text-text-secondary">
          Dimension data not available for this run.
        </p>
      )}
      {isBreadth ? (
        <>
          <section className="flex flex-col gap-3">
            <h3 className="text-base font-semibold leading-6 text-text-primary">
              Category breakdown
            </h3>
            <CategoryBreakdownTable
              home={report.home_summary}
              cohort={report.cohort_summary}
            />
          </section>
          {/* Issue #301: low-confidence caveat shown ABOVE every brand-
             derived panel on this tab when fewer than 60% of SKUs carry
             a brand. Operators reading 'TOP BRAND: X' on a menu with
             80% unattributed SKUs treated the headline as reliable; the
             caveat surfaces the partial-picture caveat so the panel
             stays useful without being misread. */}
          <BrandAttributionCaveat
            attributionPct={report.home_summary?.brand_attribution_pct}
            totalProducts={report.home_summary?.product_count}
            attributedCount={report.home_summary?.brand_attributed_count}
          />
          {/* Issue #287: brand-concentration risk is one of the
             highest-leverage Buyer findings. The review
             independently flagged that the panel was buried below
             pricing + carriage, so the Buyer persona never read it.
             Promote it to the top of the merchandising tab so the
             vendor-DD signal lands before the absolute brand-carry
             view. Only renders when at least one row crosses the 25%
             concentration floor (the panel itself handles the empty
             state). */}
          {report.extras?.brand_concentration ? (
            <BrandConcentrationView
              rows={report.extras.brand_concentration.rows ?? []}
            />
          ) : null}
          <PricingExposure home={report.home_summary} />
          <section className="flex flex-col gap-3">
            <h3 className="text-base font-semibold leading-6 text-text-primary">
              Assortment coverage
            </h3>
            <AssortmentCoverageView rows={report.assortment_coverage ?? []} />
          </section>
          <section className="flex flex-col gap-3">
            <h3 className="text-base font-semibold leading-6 text-text-primary">
              Brand carriage
            </h3>
            <BrandShelfView
              home={report.home_summary}
              leaderboard={report.leaderboard}
              cohortBrandCarry={report.extras?.cohort_brand_carry?.rows}
            />
          </section>
          {/* Issue #316: cut-candidates panel pairs with the brand-
             pickup / breadth / format-coverage cards so the 'fund
             every add with a cut' rule has concrete cuts named in
             the same report. Renders on legacy payloads too because
             the empty-state copy still explains the idea. */}
          {report.extras?.cut_candidates ? (
            <CutCandidatesView
              rows={report.extras.cut_candidates.candidates ?? []}
              summary={report.extras.cut_candidates.summary ?? ""}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * PR 3.1 (refs #152): the print Score-breakdown section stacks the 8
 * DimensionSections in alphabetical order by their short conceptual name
 * (Breadth, Compliance, Content, Freshness, Merchandising, Metadata,
 * Pricing, Polish) so the PDF page sequence (PR 3.3) reads in the same
 * order as PR 3.2's web tab strip. Display labels are not used for
 * sorting because they vary ("Disclosure Hygiene" for compliance,
 * "Menu Sync Hygiene" for freshness), which would break the intended
 * alphabetical reading order.
 */
const BREAKDOWN_DIMENSION_ORDER: DimensionKey[] = [
  "catalog_breadth",
  "compliance_signals",
  "content_quality",
  "freshness_activity",
  "merchandising",
  "metadata_completeness",
  "pricing_competitiveness",
  "polish_hygiene",
];

function orderDimensionsForBreakdown(
  dims: DimensionResult[],
): DimensionResult[] {
  const indexFor = (d: DimensionResult): number => {
    const k = (d.key ?? d.dimension) as DimensionKey | undefined;
    const idx = k ? BREAKDOWN_DIMENSION_ORDER.indexOf(k) : -1;
    // Unknown dims sink to the bottom but keep their relative input order.
    return idx === -1 ? BREAKDOWN_DIMENSION_ORDER.length : idx;
  };
  return [...dims].sort((a, b) => indexFor(a) - indexFor(b));
}

// PR 3.7 (refs #152): canonical Title Case labels match
// `DIMENSION_LABELS` in `lib/compare/report.ts` so the verdict line,
// "where you win/lose" panel, and headline insights all read the same
// label as the ToC + section heading.
const DIMENSION_LABELS_LOOKUP: Record<string, string> = {
  metadata_completeness: "Metadata Completeness",
  content_quality: "Content Quality",
  pricing_competitiveness: "Pricing Competitiveness",
  polish_hygiene: "Polish & Hygiene",
  catalog_breadth: "Catalog Breadth & Depth",
  freshness_activity: "Menu Sync Hygiene",
  merchandising: "Merchandising",
  compliance_signals: "Disclosure Hygiene",
};

function CohortOverview({
  leaderboard,
}: {
  leaderboard: ReportPayload["leaderboard"];
}): ReactElement | null {
  if (!leaderboard || leaderboard.length === 0) return null;
  const miles = leaderboard
    .map((r) => r.miles)
    .filter((m): m is number => typeof m === "number");
  const minMi = miles.length ? Math.min(...miles) : null;
  const maxMi = miles.length ? Math.max(...miles) : null;
  const totalProducts = leaderboard.reduce(
    (acc, r) => acc + (r.product_count ?? 0),
    0,
  );
  const avgProducts =
    leaderboard.length > 0
      ? Math.round(totalProducts / leaderboard.length)
      : 0;
  const scoredCount = leaderboard.filter(
    (r) => typeof r.overall_score === "number",
  ).length;
  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6">
      <h2 className="text-base leading-6 font-semibold text-text-primary">
        Who we compared you against
      </h2>
      <p className="mt-2 text-sm leading-6 text-text-secondary">
        We scored {scoredCount} of your {leaderboard.length} nearest dispensaries
        on the same data shoppers see. Together their menus carry{" "}
        <strong className="text-text-primary">
          {totalProducts.toLocaleString()}
        </strong>{" "}
        products, an average of{" "}
        <strong className="text-text-primary">
          {avgProducts.toLocaleString()}
        </strong>{" "}
        per store.
      </p>
      {minMi !== null && maxMi !== null ? (
        <p className="mt-1 text-sm leading-6 text-text-secondary">
          Distance range:{" "}
          <strong className="text-text-primary">
            {minMi.toFixed(1)} - {maxMi.toFixed(1)} miles
          </strong>{" "}
          from your store.
        </p>
      ) : null}
    </section>
  );
}

/**
 * PR 4.1 (#156, #209): one-line market-maturity callout. Lives below the
 * cohort-makeup row on both the web and print covers so an operator in
 * an Emerging or New market sees the structural pricing context before
 * reading the rec cards. Styled to match the cohort-makeup secondary
 * text so the cover does not feel chopped up.
 *
 */
interface MarketContextCalloutProps {
  state: string;
  tierLabel: string;
  pricingNote: string;
}

function MarketContextCallout({
  state,
  tierLabel,
  pricingNote,
}: MarketContextCalloutProps): ReactElement {
  const article = /^[aeiou]/i.test(tierLabel) ? "an" : "a";
  return (
    <p
      className="text-xs leading-5 text-text-secondary"
      data-testid="market-context"
    >
      Market context: {state} is {article}{" "}
      <strong className="text-text-primary">{tierLabel}</strong> market.
      {pricingNote ? ` ${pricingNote}` : ""}
    </p>
  );
}

/**
 * #256: market-maturity pill near the report H1. The full descriptive
 * callout still renders inside Summary; this badge is the at-a-glance
 * tag so an operator scanning the cover knows the maturity tier
 * the report assumed before reading another sentence.
 *
 * Suppressed when tier is "unknown" by the caller (same gate as
 * MarketContextCallout) so we never tag a market we haven't
 * characterized.
 */
interface MaturityBadgeProps {
  tier: string;
  tierLabel: string;
}

function MaturityBadge({ tier, tierLabel }: MaturityBadgeProps): ReactElement {
  // Tier-specific tone via the shared Badge primitive. Emerging/new
  // markets get the warning variant because the action plan reads
  // differently in those markets (supply constraints, longer vendor
  // lead times) - the badge tone primes that read. Mature/saturated
  // lean neutral. Both variants honor the project's --color-warning
  // and --color-text-muted tokens so the badge re-tones cleanly across
  // all four themes (mint-dark/orange-dark/forest-light/navy-light).
  const lower = tier.toLowerCase();
  const variant: "warning" | "default" =
    lower === "emerging" || lower === "new" ? "warning" : "default";
  return (
    <Badge
      variant={variant}
      className="w-fit uppercase tracking-[0.12em]"
      data-testid="maturity-badge"
    >
      {tierLabel} market
    </Badge>
  );
}

/**
 * #262: stage-aware caveat shown on the cover when the operator sits
 * in the bottom third of their cohort OR carries a sub-scale catalog
 * vs the cohort median. The full action plan still renders below; the
 * caveat tempers the "ranked lift projection" framing because for
 * early-stage / bottom-of-cohort stores the right next 90 days is
 * stabilizing the operating basics, not chasing a rank delta.
 */
function StageAwareCaveat(): ReactElement {
  return (
    <aside
      className="rounded-[var(--radius-card)] border border-warning/30 bg-warning/5 px-4 py-3 text-xs leading-5 text-text-secondary"
      data-testid="stage-aware-caveat"
    >
      <p>
        <strong className="text-text-primary">Stage-aware framing:</strong> your
        store sits in the bottom of its cohort or runs a sub-scale catalog
        relative to your competitors. Treat the ranked lift projection as
        indicative. The 90 days that move the needle most are stabilizing
        three core KPIs (in-stock rate, hours-since-menu-update, basket
        conversion) before chasing the rank delta below.
      </p>
    </aside>
  );
}

/**
 * #262: returns true when stage-aware framing should fire. Two triggers:
 *
 *   - rank in the bottom third of the cohort (rank > cohortSize * 0.66)
 *   - home product count below 75% of cohort median product count
 *
 * Either trigger fires the caveat. Conservative on edge cases (rank
 * unset, cohort empty, product counts missing) - returns false so the
 * caveat never fires on partial data.
 */
function computeStageAwareCaveatFires(input: {
  rank: number | null | undefined;
  cohortSize: number;
  homeProductCount: number;
  cohortMedianProducts: number;
}): boolean {
  const { rank, cohortSize, homeProductCount, cohortMedianProducts } = input;
  const rankFires =
    typeof rank === "number" &&
    rank > 0 &&
    cohortSize > 0 &&
    rank >= Math.ceil(cohortSize * 0.66);
  const productFires =
    homeProductCount > 0 &&
    cohortMedianProducts > 0 &&
    homeProductCount < cohortMedianProducts * 0.75;
  return rankFires || productFires;
}
