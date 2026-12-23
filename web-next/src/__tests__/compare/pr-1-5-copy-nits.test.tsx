/**
 * PR 1.5 (#270, #265, #264, #269, #263, #266, #267, #268, #271, #273):
 * Sweep up 11 NIT-severity copy bugs across the Market Scan paid report.
 *
 * Each `describe` block pins behavior for one issue (or a tightly-coupled
 * pair) so a regression points at the right ticket.
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import type {
  DimensionKey,
  DimensionResult,
  ImprovementEntry,
  LeaderboardRow,
  ReportPayload,
} from "@/lib/compare/report";

// Stub Next nav (PaidReportView indirectly imports usePathname).
vi.mock("next/navigation", () => ({
  usePathname: () => "/market-scan/report/run-pr15",
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("next/link", () => ({
  __esModule: true,
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { PaidReportView } from "@/app/market-scan/report/[id]/PaidReportView";
import { ActionPlan } from "@/components/compare/ActionPlan";
import { DimensionCard } from "@/components/compare/DimensionCard";

const DIM_KEYS: DimensionKey[] = [
  "metadata_completeness",
  "content_quality",
  "pricing_competitiveness",
  "polish_hygiene",
  "catalog_breadth",
  "freshness_activity",
  "merchandising",
  "compliance_signals",
];

interface ReportOptions {
  cohortSize?: number;
  rank?: number;
  dimensions?: DimensionResult[];
  improvements?: ImprovementEntry[];
}

function makeReport(opts: ReportOptions = {}): ReportPayload {
  const cohortSize = opts.cohortSize ?? 7;
  const rank = opts.rank ?? 2;
  const dim_scores = Object.fromEntries(
    DIM_KEYS.map((k) => [k, 70]),
  ) as Record<DimensionKey, number>;
  const leaderboard: LeaderboardRow[] = Array.from(
    { length: cohortSize },
    (_, i) => ({
      dispensary_id: `comp-${i}`,
      name: `Competitor ${i + 1}`,
      city: "Phoenix",
      state: "AZ",
      miles: 1 + i * 0.5,
      rank: i + 1,
      overall_score: 90 - i * 2,
      dim_scores,
      product_count: 200,
      is_home: false,
    }),
  );
  const dimensions: DimensionResult[] =
    opts.dimensions ??
    DIM_KEYS.map((k) => ({
      key: k,
      label: k.replace(/_/g, " "),
      home_score: 70,
      cohort_median: 65,
      top_performer: { name: "Top Co", score: 90 },
      weight: 0.125,
      evidence: {},
    }));
  const improvements: ImprovementEntry[] =
    opts.improvements ?? [
      {
        id: "imp-1",
        title: "Disclose THC% on 120 SKUs",
        action: "Pull from manufacturer COA.",
        dimension: "compliance_signals",
        estimated_impact: 4.2,
        severity: "high",
      },
    ];
  return {
    run_id: "run-pr15",
    run_status: "completed",
    tier: "paid",
    rubric_version: "2026.5",
    created_at: new Date().toISOString(),
    completed_at: new Date().toISOString(),
    home_store: {
      id: "home-1",
      name: "Home Dispensary",
      city: "Phoenix",
      state: "AZ",
    },
    overall_score: 71,
    cohort_median: 65,
    rank,
    cohort_size: cohortSize,
    leaderboard,
    dimensions,
    improvements,
    home_summary: {
      product_count: 350,
    },
    cohort_summary: {
      cohort_size: cohortSize,
      avg_product_count: 280,
      median_product_count: 270,
      max_product_count: 500,
      unique_brand_count: 120,
      avg_brands_per_store: 35,
      category_avg: {},
    },
    headline_insights: [],
  };
}

describe("PR 1.5 - copy nits sweep", () => {
  describe("#271 - DimensionCard weight rendering", () => {
    it("renders an 8-dimension equal-weight rubric as 12.5%, not 13%", () => {
      const dim: DimensionResult = {
        key: "content_quality",
        label: "Content quality",
        home_score: 78,
        cohort_median: 65,
        top_performer: { name: "Top", score: 92 },
        weight: 0.125,
        evidence: {},
      };
      const { container } = render(<DimensionCard dimension={dim} />);
      const text = container.textContent ?? "";
      expect(text).toContain("12.5%");
      // Math.round(0.125 * 100) = 13. Pin that we no longer ship the
      // round-up. 13% would total 104% across 8 dims and read as a math
      // bug to anyone summing the column.
      expect(text).not.toMatch(/\b13%/);
    });
  });

  describe("#268 - Verdict 'Strongest at X' uses cohort delta, not absolute score", () => {
    it("picks the dim with the largest delta vs cohort median (catalog_breadth tie should NOT win)", () => {
      // catalog_breadth is tied (delta 0),
      // compliance_signals is the genuine outperformer (delta 15).
      const dimensions: DimensionResult[] = [
        {
          key: "catalog_breadth",
          label: "Catalog breadth",
          home_score: 100,
          cohort_median: 100,
          weight: 0.125,
          evidence: {},
        },
        {
          key: "compliance_signals",
          label: "Compliance signals",
          home_score: 85,
          cohort_median: 70,
          weight: 0.125,
          evidence: {},
        },
        {
          key: "merchandising",
          label: "Merchandising",
          home_score: 30,
          cohort_median: 65,
          weight: 0.125,
          evidence: {},
        },
      ];
      const report = makeReport({ dimensions });
      const { container } = render(
        <PaidReportView report={report} activeTab="summary" />,
      );
      const verdict = container.querySelector(
        '[data-testid="verdict-card"]',
      );
      expect(verdict).not.toBeNull();
      const text = verdict?.textContent ?? "";
      expect(text).toContain("Strongest at disclosure hygiene");
      // The bug we just fixed: don't surface a tied dim as "strongest".
      expect(text).not.toContain("Strongest at catalog breadth");
      // Weakest delta (-35) is below the -5 threshold so it surfaces.
      expect(text).toContain("weakest at merchandising");
    });

    it("never calls a CSV menu's freshness the strongest or weakest dimension", () => {
      const dim = (key: DimensionResult["key"], score: number): DimensionResult => ({
        key,
        home_score: score,
        cohort_median: 50,
        weight: 0.125,
        evidence: { age_hours: null, instock_ratio: null },
      });
      for (const freshness of [100, 0]) {
        const report = makeReport({
          dimensions: [dim("freshness_activity", freshness), dim("compliance_signals", 60), dim("merchandising", 40)],
        });
        const { container, unmount } = render(
          <PaidReportView report={report} activeTab="summary" />,
        );
        const text =
          container.querySelector('[data-testid="verdict-card"]')?.textContent ?? "";
        expect(text).toContain("Strongest at disclosure hygiene");
        expect(text).toContain("weakest at merchandising");
        unmount();
      }
    });
  });

  describe("#267 - KeyStats 'behind you' phrasing", () => {
    it("uses 'stores ranked below' instead of opaque 'behind you'", () => {
      const report = makeReport({ cohortSize: 7, rank: 2 });
      const { container } = render(
        <PaidReportView report={report} activeTab="summary" />,
      );
      const stats = container.querySelector('[data-testid="key-stats"]');
      expect(stats).not.toBeNull();
      const text = stats?.textContent ?? "";
      expect(text).toContain("5 stores ranked below");
      expect(text).not.toContain("5 behind you");
    });
  });

  describe("#265 - ActionPlan rank projection arrow is ASCII", () => {
    it("renders no Unicode rightwards-arrow (U+2192) in the rank projection", () => {
      const improvements: ImprovementEntry[] = [
        {
          id: "imp-rank-1",
          title: "Disclose THC%",
          action: "a",
          severity: "high",
          estimated_impact: 4.2,
          dimension: "compliance_signals",
        },
      ];
      const leaderboard: LeaderboardRow[] = [
        { dispensary_id: "a", name: "A", overall_score: 70 },
        { dispensary_id: "b", name: "B", overall_score: 62 },
        { dispensary_id: "c", name: "C", overall_score: 55 },
        { dispensary_id: "d", name: "D", overall_score: 40 },
      ];
      const { container } = render(
        <ActionPlan
          improvements={improvements}
          homeScore={53}
          leaderboard={leaderboard}
          currentRank={4}
        />,
      );
      const text = container.textContent ?? "";
      // → is the Unicode right arrow that &rarr; expands to. We
      // render the ASCII -> instead so PDFs and copy-paste are clean.
      expect(text).not.toContain("→");
      // Sanity-check the expected ASCII pattern is present somewhere.
      expect(text).toContain("->");
    });
  });

  describe("#264 / #269 - 'static cohort' qualifier reframe", () => {
    it("acknowledges that real rank converges if competitors invest too", () => {
      const improvements: ImprovementEntry[] = [
        {
          id: "imp-rank-1",
          title: "Disclose THC%",
          action: "a",
          severity: "high",
          estimated_impact: 4.2,
          dimension: "compliance_signals",
        },
      ];
      const leaderboard: LeaderboardRow[] = [
        { dispensary_id: "a", name: "A", overall_score: 70 },
        { dispensary_id: "b", name: "B", overall_score: 62 },
        { dispensary_id: "c", name: "C", overall_score: 55 },
      ];
      const { container } = render(
        <ActionPlan
          improvements={improvements}
          homeScore={53}
          leaderboard={leaderboard}
          currentRank={4}
        />,
      );
      const projection = container.querySelector(
        '[data-testid="rank-projection"]',
      );
      expect(projection).not.toBeNull();
      const text = projection?.textContent ?? "";
      expect(text).not.toContain(
        "Assumes competitor menus stay static during your sprint",
      );
      expect(text).toContain("converges");
    });
  });

  describe("#266 - Exec summary clarifies Top 3 vs full plan delta", () => {
    it("renders a footnote when full plan exceeds the displayed top 3", () => {
      // Five improvements: top 3 sum to 12, total sums to 15. Delta of 3
      // pts is the gap a Manager reading the exec summary in isolation
      // would otherwise have to discover by reading the rest of the PDF.
      const improvements: ImprovementEntry[] = [
        {
          id: "i1",
          title: "Top action 1",
          action: "a",
          dimension: "compliance_signals",
          estimated_impact: 5,
          severity: "high",
        },
        {
          id: "i2",
          title: "Top action 2",
          action: "a",
          dimension: "metadata_completeness",
          estimated_impact: 4,
          severity: "high",
        },
        {
          id: "i3",
          title: "Top action 3",
          action: "a",
          dimension: "polish_hygiene",
          estimated_impact: 3,
          severity: "medium",
        },
        {
          id: "i4",
          title: "Next action 4",
          action: "a",
          dimension: "freshness_activity",
          estimated_impact: 2,
          severity: "low",
        },
        {
          id: "i5",
          title: "Later action 5",
          action: "a",
          dimension: "merchandising",
          estimated_impact: 1,
          severity: "low",
        },
      ];
      const report = makeReport({ improvements });
      const { container } = render(
        <PaidReportView report={report} activeTab="summary" />,
      );
      const exec = container.querySelector(
        '[data-testid="print-executive-summary"]',
      );
      expect(exec).not.toBeNull();
      const footnote = exec?.querySelector(
        '[data-testid="exec-summary-top3-footnote"]',
      );
      expect(footnote).not.toBeNull();
      const footText = footnote?.textContent ?? "";
      expect(footText).toMatch(/Showing top 3/);
      expect(footText).toMatch(/\+12\.0 pts/);
      expect(footText).toMatch(/5 items/);
      expect(footText).toMatch(/\+15\.0 pts/);
    });

    it("hides the footnote when the full plan only has 3 (or fewer) items", () => {
      const improvements: ImprovementEntry[] = [
        {
          id: "i1",
          title: "Only action 1",
          action: "a",
          dimension: "compliance_signals",
          estimated_impact: 5,
          severity: "high",
        },
        {
          id: "i2",
          title: "Only action 2",
          action: "a",
          dimension: "metadata_completeness",
          estimated_impact: 4,
          severity: "high",
        },
        {
          id: "i3",
          title: "Only action 3",
          action: "a",
          dimension: "polish_hygiene",
          estimated_impact: 3,
          severity: "medium",
        },
      ];
      const report = makeReport({ improvements });
      const { container } = render(
        <PaidReportView report={report} activeTab="summary" />,
      );
      const exec = container.querySelector(
        '[data-testid="print-executive-summary"]',
      );
      const footnote = exec?.querySelector(
        '[data-testid="exec-summary-top3-footnote"]',
      );
      expect(footnote).toBeNull();
    });
  });

  describe("#270 / #273 - em-dash sweep across the rendered report", () => {
    it("renders no em-dash (U+2014) or en-dash (U+2013) anywhere in PaidReportView", () => {
      const report = makeReport();
      const { container } = render(
        <PaidReportView report={report} activeTab="summary" />,
      );
      const text = container.textContent ?? "";
      expect(text).not.toContain("—");
      expect(text).not.toContain("–");
    });
  });
});
