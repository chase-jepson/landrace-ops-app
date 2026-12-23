import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type {
  DimensionKey,
  DimensionResult,
  ReportPayload,
} from "@/lib/compare/report";

// PR 3.2 (closes #152): the single "Score breakdown" tab is replaced by 8
// first-class dimension tabs. These tests assert (a) all 8 tab labels are
// present on the tab strip, (b) selecting a per-dim tab renders only that
// dimension's section, and (c) the alphabetical web order matches the spec.

vi.mock("next/navigation", () => ({
  usePathname: () => "/market-scan/report/run-42",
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

function makeDim(key: DimensionKey, home_score: number): DimensionResult {
  return {
    key,
    label: key.replace(/_/g, " "),
    home_score,
    cohort_median: 60,
    top_performer: { name: "Top Co", score: 90 },
    weight: 0.125,
    evidence: { total: 100 },
  };
}

function makeReport(): ReportPayload {
  const dim_scores = Object.fromEntries(
    DIM_KEYS.map((k) => [k, 70]),
  ) as Record<DimensionKey, number>;
  return {
    run_id: "run-42",
    run_status: "completed",
    tier: "paid",
    rubric_version: "2026.4",
    created_at: new Date().toISOString(),
    completed_at: new Date().toISOString(),
    home_store: {
      id: "home-1",
      name: "Home Dispensary",
      city: "Los Angeles",
      state: "CA",
    },
    overall_score: 71,
    cohort_median: 65,
    rank: 3,
    cohort_size: 21,
    leaderboard: [
      {
        dispensary_id: "home-1",
        name: "Home Dispensary",
        rank: 3,
        overall_score: 71,
        dim_scores,
        is_home: true,
      },
    ],
    dimensions: DIM_KEYS.map((k, i) => makeDim(k, 70 + i)),
    improvements: [
      {
        id: "imp-pricing",
        dimension: "pricing_competitiveness",
        title: "Trim premium SKUs that are 2x cohort median",
        action: "Adjust top-shelf pricing.",
        estimated_impact: 2.4,
        severity: "high",
      },
      {
        id: "imp-compliance",
        dimension: "compliance_signals",
        title: "Surface THC% on 40 SKUs",
        action: "Backfill THC% on missing SKUs.",
        estimated_impact: 1.6,
        severity: "medium",
      },
    ],
  };
}

const ALPHABETICAL_TAB_LABELS = [
  "Breadth",
  "Compliance",
  "Content",
  "Freshness",
  "Merchandising",
  "Metadata",
  "Pricing",
  "Polish",
];

describe("PaidReportView - 8 dimension tabs (PR 3.2)", () => {
  it("renders all 8 dimension tabs in the sticky tab bar in alphabetical order", () => {
    const report = makeReport();
    const { getByTestId } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const stickyBar = getByTestId("sticky-tabbar");
    const tabText = stickyBar.textContent ?? "";
    for (const label of ALPHABETICAL_TAB_LABELS) {
      expect(tabText).toContain(label);
    }
    // Order assertion: each label's first index in the tab bar text must be
    // strictly increasing. This catches a regression where a tab is moved
    // out of alphabetical order.
    const indices = ALPHABETICAL_TAB_LABELS.map((label) =>
      tabText.indexOf(label),
    );
    for (let i = 1; i < indices.length; i++) {
      expect(indices[i]).toBeGreaterThan(indices[i - 1]);
    }
  });

  // PR 3.6 (refs #152): the legacy "By category", "Assortment", and
  // "Brands" tabs collapsed into the Breadth dim tab. Final strip is
  // 11 tabs: Summary, Leaderboard, 8 dims, Improvements.
  it("does NOT render the legacy By-category / Assortment / Brands tabs", () => {
    const report = makeReport();
    const { getByTestId } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const stickyBar = getByTestId("sticky-tabbar");
    const tabText = stickyBar.textContent ?? "";
    expect(tabText).not.toContain("By category");
    expect(tabText).not.toContain("Assortment");
    // "Brands" appears as a sub-section header inside the Breadth tab,
    // but the sticky bar must not advertise it as a top-level tab.
    // Match the standalone "Brands" tab label, not "Brand carriage".
    expect(tabText).not.toMatch(/(^|\s)Brands(\s|$)/);
  });

  it("Breadth tab renders the merged Category / PricingExposure / Assortment / Brand carriage content", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="dim-breadth" />,
    );
    // Scope to the screen-visible report body, not the PrintButton's
    // own print:hidden wrapper which sits above the tab strip.
    const screen = container.querySelector(
      '[data-testid="paid-report-view"]',
    );
    expect(screen).not.toBeNull();
    const text = screen?.textContent ?? "";
    expect(text).toContain("Category breakdown");
    expect(text).toContain("Assortment coverage");
    expect(text).toContain("Brand carriage");
  });

  it("activeTab=dim-pricing renders only the pricing dimension section", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="dim-pricing" />,
    );
    // Scope to the screen-visible container - the print:flex DOM still
    // stacks all 8 dims for the PDF path until PR 3.3 restructures it.
    const sections = container.querySelectorAll(
      '.print\\:hidden [data-testid="dimension-section"]',
    );
    expect(sections.length).toBe(1);
    expect(sections[0].getAttribute("data-dimension-key")).toBe(
      "pricing_competitiveness",
    );
    // Negative assertion: the compliance section must NOT render on the
    // pricing tab in the screen view. One tab = one dim. The print:flex
    // container still stacks all 8 for the PDF until PR 3.3 - we scope.
    const complianceSection = container.querySelector(
      '.print\\:hidden [data-dimension-key="compliance_signals"]',
    );
    expect(complianceSection).toBeNull();
  });

  it("activeTab=dim-compliance renders only the compliance dimension section", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="dim-compliance" />,
    );
    // Scope to the screen-visible container - the print:flex DOM still
    // stacks all 8 dims for the PDF path until PR 3.3 restructures it.
    const sections = container.querySelectorAll(
      '.print\\:hidden [data-testid="dimension-section"]',
    );
    expect(sections.length).toBe(1);
    expect(sections[0].getAttribute("data-dimension-key")).toBe(
      "compliance_signals",
    );
  });

  it("each per-dim tab still renders the CohortStrengths context panel above the section", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="dim-merchandising" />,
    );
    // CohortStrengths is the "you vs cohort across dims" recap. It MUST
    // remain on each dim tab so the operator sees how the dim ranks.
    const cohortStrengths = container.querySelector(
      '[data-testid="cohort-strengths"]',
    );
    expect(cohortStrengths).not.toBeNull();
  });
});
