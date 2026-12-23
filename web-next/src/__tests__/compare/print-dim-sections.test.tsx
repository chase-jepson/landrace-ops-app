import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type {
  DimensionKey,
  DimensionResult,
  ReportPayload,
} from "@/lib/compare/report";

// PR 3.3 (refs #152): the printed PDF used to render a single
// "Score breakdown" section that stacked all 8 DimensionSections
// inside one PrintSection. PR 3.3 splits that into 8 sibling
// PrintSections, one per dim, each starting on a fresh page so the
// printed PDF reads as 8 distinct chapters - mirroring the 8 web tabs
// PR 3.2 introduced. This test pins the new shape so a future
// refactor that re-collapses the dims back into one wrapper fails
// loudly.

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

// Spec'd alphabetical order by short conceptual name. Same order as
// PR 3.2's web tab strip (BREAKDOWN_DIMENSION_ORDER in PaidReportView).
const ALPHABETICAL_DIM_KEYS: DimensionKey[] = [
  "catalog_breadth",
  "compliance_signals",
  "content_quality",
  "freshness_activity",
  "merchandising",
  "metadata_completeness",
  "pricing_competitiveness",
  "polish_hygiene",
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
    ],
  };
}

function getPrintContainer(container: HTMLElement): Element {
  // The print container is the sibling that's screen-hidden but
  // print-visible. jsdom does not honor the `hidden` class so it still
  // renders; we just scope the query to that subtree to keep the
  // assertions focused on the PDF DOM.
  const printContainer = container.querySelector(".hidden.print\\:flex");
  if (!printContainer) {
    throw new Error("Print container (.hidden.print:flex) not found");
  }
  return printContainer;
}

describe("PaidReportView - print path: 8 dim sections (PR 3.3)", () => {
  it("renders 8 DimensionSection components inside the print container", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const printDimSections = printContainer.querySelectorAll(
      '[data-testid="dimension-section"]',
    );
    expect(printDimSections.length).toBe(8);
  });

  it("each printed DimensionSection has forPrint set (no 'See full action plan' link)", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const printDimSections = printContainer.querySelectorAll(
      '[data-testid="dimension-section"]',
    );
    expect(printDimSections.length).toBe(8);
    // forPrint=true suppresses the "See full action plan ->" anchor that
    // routes to ?tab=improvements. Its presence in any printed section
    // would mean the print path is no longer passing forPrint.
    for (const section of Array.from(printDimSections)) {
      const actionPlanLink = section.querySelector(
        'a[href="?tab=improvements"]',
      );
      expect(actionPlanLink).toBeNull();
    }
  });

  it("renders the 8 dim sections in spec'd alphabetical order by anchor id", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const printDimSections = printContainer.querySelectorAll(
      '[data-testid="dimension-section"]',
    );
    const orderedKeys = Array.from(printDimSections).map((s) =>
      s.getAttribute("data-dimension-key"),
    );
    expect(orderedKeys).toEqual(ALPHABETICAL_DIM_KEYS);
  });

  it("each printed dim section starts on a new page (break-before-page)", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    // The dim PrintSection wrappers carry data-print-page-break (set by
    // PrintSection) plus a Tailwind print page-break utility so each
    // dim renders on a fresh PDF page. Look for at least 8 wrappers
    // with break-before-page in the print container.
    const pageBreakSections = printContainer.querySelectorAll(
      "section.break-before-page",
    );
    expect(pageBreakSections.length).toBeGreaterThanOrEqual(8);
  });

  // PR 3.8 (refs #152): the cover PrintSection is the FIRST child of
  // the print container. It must NOT carry a `break-before-page` class -
  // if it does, Chromium emits a blank page 1 and pushes the cover
  // onto page 2, which is what the original bug reported. Pin the
  // cover's class to `break-inside-avoid` only so a future refactor
  // that re-introduces a blanket page break on the first section
  // fails this test.
  it("first PrintSection (cover) does not start with break-before-page", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const firstSection = printContainer.querySelector(
      "section[data-print-page-break]",
    );
    expect(firstSection).not.toBeNull();
    // Cover should be break-inside-avoid only - no leading page break.
    expect(firstSection?.classList.contains("break-before-page")).toBe(false);
    // Sanity: the cover sub-section is inside it.
    expect(firstSection?.querySelector('[data-testid="print-cover"]')).not.toBeNull();
  });

  // PR 3.8 (refs #152): the inner cover panel previously carried
  // `break-after-page` to force a page break after it. With every
  // subsequent PrintSection already setting `break-before-page` via
  // the `breakBefore` prop, that after-class was redundant - and
  // worse, it can stack with the next section's break to create a
  // blank page between the cover and Methodology. The class is
  // dropped; this test pins it.
  it("inner cover panel does not stack a redundant break-after-page", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const cover = container.querySelector('[data-testid="print-cover"]');
    expect(cover).not.toBeNull();
    expect(cover?.classList.contains("break-after-page")).toBe(false);
  });

  it("does not render the legacy single 'Score breakdown' wrapper", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    // The legacy wrapper rendered `<h2>Score breakdown</h2>` above the
    // stacked dim sections. After PR 3.3 the wrapper is gone and each
    // dim's own h2 (from DimensionSection) is the page heading.
    const headings = printContainer.querySelectorAll("h2");
    for (const h2 of Array.from(headings)) {
      expect(h2.textContent ?? "").not.toBe("Score breakdown");
    }
  });
});
