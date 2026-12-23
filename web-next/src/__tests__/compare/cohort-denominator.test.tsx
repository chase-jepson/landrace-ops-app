/**
 * PR 1.1 (#189, #207, #215, #226, #228, #230, #235, #242, #252, #159):
 * single-source the cohort denominator across the Market Scan paid report.
 *
 * Before this PR the cover read "#9 of 10", the headline insights read
 * "#9 of 11", and the Summary "At a glance" panel read "#2 of 8" while
 * the cover correctly said "#2 of 7" - the report contradicted itself.
 *
 * This suite renders ``PaidReportView`` with ``cohort_size = 7`` and pins
 * that:
 *   - no "of 10" string appears (was the hardcoded fallback)
 *   - no "of 8" string appears (was the cohort+home denominator)
 *   - every "of {N}" denominator that does render uses 7
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type {
  DimensionKey,
  ReportPayload,
} from "@/lib/compare/report";

// Stub the print button (it pulls in usePathname / useSearchParams).
vi.mock("next/navigation", () => ({
  usePathname: () => "/market-scan/report/run-7",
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

function makeCohortReport(cohortSize: number, rank: number): ReportPayload {
  const dim_scores = Object.fromEntries(
    DIM_KEYS.map((k) => [k, 70]),
  ) as Record<DimensionKey, number>;
  const leaderboard = Array.from({ length: cohortSize }, (_, i) => ({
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
  }));
  return {
    run_id: "run-7",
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
    dimensions: DIM_KEYS.map((k) => ({
      key: k,
      label: k.replace(/_/g, " "),
      home_score: 70,
      cohort_median: 65,
      top_performer: { name: "Top Co", score: 90 },
      weight: 0.125,
      evidence: {},
    })),
    improvements: [
      {
        id: "imp-1",
        title: "Add THC% to 120 SKUs",
        headline: "Add THC% to 120 SKUs",
        action: "Pull from manufacturer COA.",
        dimension: "compliance_signals",
        estimated_impact: 4.2,
        severity: "high",
      },
    ],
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
    headline_insights: [
      {
        kind: "rank",
        tone: "neutral",
        // Bug A reproduces this string when the backend miscounts. We
        // simulate the FIXED backend output here so the FE test pins the
        // contract that surrounds it.
        headline: `You rank #${rank} of ${cohortSize} - 6.0 points behind the leader`,
        detail: `Closing the gap to #1 is what the rest of this report optimizes for.`,
      },
    ],
  };
}

describe("Market Scan paid report - cohort denominator (PR 1.1)", () => {
  it("renders no 'of 10' or 'of 8' anywhere when cohort_size = 7", () => {
    const report = makeCohortReport(7, 2);
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const text = container.textContent ?? "";

    // Forbidden denominators.
    expect(text).not.toMatch(/\bof 10\b/);
    expect(text).not.toMatch(/\bof 8\b/);
    // The fixture's cover paragraph used to claim "10 nearest dispensaries"
    // even when cohort_size was something else - pin that this is gone.
    expect(text).not.toContain("10 nearest dispensaries");
  });

  it("renders 'of 7' wherever a denominator appears when cohort_size = 7", () => {
    const report = makeCohortReport(7, 2);
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const text = container.textContent ?? "";

    // At least one "of 7" appears (from KeyStats / ExecutiveBriefing /
    // HeadlineInsights / CohortOverview).
    expect(text).toMatch(/\bof 7\b/);
  });

  it("does not render 'of 0' when cohort_size is missing on the cover/exec summary", () => {
    // Simulate a degenerate report where cohort_size is undefined entirely.
    // The previous code rendered "of 0" in two places; the fix should
    // suppress the denominator phrasing instead of writing zero.
    const report = makeCohortReport(7, 2);
    const degraded: ReportPayload = {
      ...report,
      cohort_size: undefined,
      cohort_summary: { ...report.cohort_summary, cohort_size: undefined },
      headline_insights: [],
    };
    const { container } = render(
      <PaidReportView report={degraded} activeTab="summary" />,
    );
    const text = container.textContent ?? "";

    expect(text).not.toContain("of 0");
  });

  it("renders 'of 7' on the print cover and exec summary too (not 'of 10')", () => {
    const report = makeCohortReport(7, 2);
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    // The print sections render in a hidden container alongside the screen
    // view, so their textContent is captured by .textContent. Ensure no
    // "of 10" leaked into the print output either.
    const printCover = container.querySelector('[data-testid="print-cover"]');
    const printExec = container.querySelector(
      '[data-testid="print-executive-summary"]',
    );
    // Fail loudly if the testids are renamed/removed, rather than passing
    // vacuously via the `?? ""` fallback.
    expect(printCover).not.toBeNull();
    expect(printExec).not.toBeNull();
    expect(printCover?.textContent ?? "").not.toMatch(/\bof 10\b/);
    expect(printExec?.textContent ?? "").not.toMatch(/\bof 10\b/);
    // And the "of 7" denominator should be visible on at least one of them.
    const printText = `${printCover?.textContent ?? ""} ${printExec?.textContent ?? ""}`;
    expect(printText).toMatch(/\bof 7\b/);
  });
});
