import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type {
  DimensionKey,
  DimensionResult,
  ReportPayload,
} from "@/lib/compare/report";

// PR 3.4 (closes #150 #151): the printed PDF gains a real Table of
// Contents on page 2 (alongside Methodology), each entry is a clickable
// anchor link, the section order is reshuffled, and the trailing
// Methodology PrintSection is removed since Methodology now lives on
// page 2 with the ToC.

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

// Spec'd alphabetical order by short conceptual name (matches
// BREAKDOWN_DIMENSION_ORDER in PaidReportView and the PR 3.3 dim
// section order).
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

const DIM_LABELS: Record<DimensionKey, string> = {
  metadata_completeness: "Metadata Completeness",
  content_quality: "Content Quality",
  pricing_competitiveness: "Pricing Competitiveness",
  polish_hygiene: "Polish & Hygiene",
  catalog_breadth: "Catalog Breadth & Depth",
  freshness_activity: "Freshness & Activity",
  merchandising: "Merchandising",
  compliance_signals: "Compliance Signals",
};

function makeDim(key: DimensionKey, home_score: number): DimensionResult {
  return {
    key,
    label: DIM_LABELS[key],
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
  const printContainer = container.querySelector(".hidden.print\\:flex");
  if (!printContainer) {
    throw new Error("Print container (.hidden.print:flex) not found");
  }
  return printContainer;
}

describe("PaidReportView - print path: ToC + cover + methodology (PR 3.4)", () => {
  it("ToC renders the new entries in the new order with clickable anchor links", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const toc = printContainer.querySelector('[data-testid="print-toc"]');
    expect(toc).not.toBeNull();
    if (!toc) return;

    const anchors = Array.from(toc.querySelectorAll("a")) as HTMLAnchorElement[];
    // PR 3.6 (refs #152): final order is Cover -> Methodology ->
    // Summary (absorbs Executive Summary) -> Leaderboard -> 8 dims ->
    // Improvements Detail -> (Deeper Signals) -> Action Plan. The
    // Category Breakdown / Brands entries are gone since their content
    // now lives inside the Breadth dim and the dim sections.
    // PR 3.7 (refs #152): the ToC now drops the toTitleCase helper.
    // Labels are preserved from the backend payload as-is when the
    // supplied label has detail beyond the canonical name; when the
    // supplied label is just a casing variant of the canonical (e.g.
    // "Disclosure hygiene"), the canonical Title Case wins. The
    // fixture below writes labels that are already the right casing
    // for the legacy "Compliance Signals" / "Freshness & Activity"
    // names so the ToC keeps them; for "Catalog Breadth & Depth" /
    // "Polish & Hygiene" the supplied label is a casing match of the
    // canonical so either path lands on the same string.
    const expected: ReadonlyArray<[string, string]> = [
      ["Cover", "#print-cover"],
      ["Methodology", "#print-methodology"],
      ["Summary", "#print-summary"],
      ["Leaderboard", "#print-leaderboard"],
      ["Catalog Breadth & Depth", "#dim-catalog_breadth"],
      ["Compliance Signals", "#dim-compliance_signals"],
      ["Content Quality", "#dim-content_quality"],
      ["Freshness & Activity", "#dim-freshness_activity"],
      ["Merchandising", "#dim-merchandising"],
      ["Metadata Completeness", "#dim-metadata_completeness"],
      ["Pricing Competitiveness", "#dim-pricing_competitiveness"],
      ["Polish & Hygiene", "#dim-polish_hygiene"],
      ["Improvements Detail", "#print-improvements-detail"],
      ["Action Plan", "#print-action-plan"],
    ];
    expect(anchors.length).toBe(expected.length);
    expected.forEach(([label, href], i) => {
      expect(anchors[i].getAttribute("href")).toBe(href);
      expect(anchors[i].textContent ?? "").toContain(label);
    });
  });

  it("includes 'Deeper Signals' entry only when report.extras is set", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const toc = printContainer.querySelector('[data-testid="print-toc"]');
    expect(toc).not.toBeNull();
    if (!toc) return;
    const labels = Array.from(toc.querySelectorAll("a")).map(
      (a) => a.textContent ?? "",
    );
    expect(labels.some((l) => l.includes("Deeper Signals"))).toBe(false);
  });

  it("the 8 dim ToC entries are rendered in alphabetical key order", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const toc = printContainer.querySelector('[data-testid="print-toc"]');
    expect(toc).not.toBeNull();
    if (!toc) return;
    const dimAnchors = Array.from(toc.querySelectorAll("a")).filter((a) =>
      (a.getAttribute("href") ?? "").startsWith("#dim-"),
    );
    const orderedKeys = dimAnchors.map((a) =>
      (a.getAttribute("href") ?? "").replace("#dim-", ""),
    );
    expect(orderedKeys).toEqual(ALPHABETICAL_DIM_KEYS);
  });

  it("Methodology lives on page 2 (its own PrintSection) and ToC on page 3", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const methodologyById = printContainer.querySelector("#print-methodology");
    expect(methodologyById).not.toBeNull();
    const methodology = printContainer.querySelector(
      '[data-testid="methodology"]',
    );
    expect(methodology).not.toBeNull();
    // PR 3.6 (refs #152): Methodology and ToC are now on separate pages.
    // Methodology gets its own page right after the cover; ToC follows
    // on the next page so a reader sees the methodology context before
    // the section index.
    const toc = printContainer.querySelector('[data-testid="print-toc"]');
    expect(toc).not.toBeNull();
    // Confirm methodology and toc are NOT in the same PrintSection.
    const methodologySection = methodology?.closest("section[data-print-page-break]");
    const tocSection = toc?.closest("section[data-print-page-break]");
    expect(methodologySection).not.toBe(tocSection);
  });

  it("PDF section order matches the new spec", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    // Look at top-level PrintSection wrappers only (the dim sections
    // also carry data-print-page-break, but they're siblings of the
    // structural sections we want to order-check, not children).
    const topLevel = Array.from(printContainer.children).filter(
      (n): n is HTMLElement =>
        n instanceof HTMLElement && n.hasAttribute("data-print-page-break"),
    );
    const orderedKeys: string[] = [];
    topLevel.forEach((node) => {
      const id = node.id;
      const cover = node.querySelector('[data-testid="print-cover"]');
      const toc = node.querySelector('[data-testid="print-toc"]');
      const methodology = node.querySelector('[data-testid="methodology"]');
      const dimSection = node.querySelector('[data-testid="dimension-section"]');
      if (cover) orderedKeys.push("cover");
      else if (methodology && !toc) orderedKeys.push("methodology");
      else if (toc) orderedKeys.push("toc");
      else if (id === "print-action-plan") orderedKeys.push("action-plan");
      else if (id === "print-summary") orderedKeys.push("summary");
      else if (id === "print-leaderboard") orderedKeys.push("leaderboard");
      else if (dimSection) {
        const key = dimSection.getAttribute("data-dimension-key") ?? "dim";
        orderedKeys.push(`dim:${key}`);
      } else if (id === "print-improvements-detail")
        orderedKeys.push("improvements-detail");
      else if (id === "print-deeper-signals")
        orderedKeys.push("deeper-signals");
    });
    // PR 3.6 (refs #152): Methodology is its own page, ToC follows on
    // page 3, Summary absorbs the former Executive Summary (so no
    // standalone exec section), Category breakdown / Brands are gone
    // (folded into Breadth + the dim sections), and Action Plan moves
    // to the very end.
    expect(orderedKeys).toEqual([
      "cover",
      "methodology",
      "toc",
      "summary",
      "leaderboard",
      "dim:catalog_breadth",
      "dim:compliance_signals",
      "dim:content_quality",
      "dim:freshness_activity",
      "dim:merchandising",
      "dim:metadata_completeness",
      "dim:pricing_competitiveness",
      "dim:polish_hygiene",
      "improvements-detail",
      "action-plan",
    ]);
  });

  it("does not render a trailing Methodology PrintSection (page 2 owns Methodology now)", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const methodologySections = printContainer.querySelectorAll(
      '[data-testid="methodology"]',
    );
    // Exactly one Methodology in the print container - the one on page 2.
    expect(methodologySections.length).toBe(1);
  });

  it("each anchor target section has a matching id attribute", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    // PR 3.6 (refs #152): print-executive-summary id is now an inner
    // section inside the Summary block (the merged exec recap), not a
    // standalone PrintSection. print-category-breakdown and print-brands
    // are gone entirely - their content lives inside the Breadth dim.
    const expectedIds = [
      "print-cover",
      "print-methodology",
      "print-executive-summary",
      "print-action-plan",
      "print-summary",
      "print-leaderboard",
      "print-improvements-detail",
    ];
    for (const id of expectedIds) {
      const node = printContainer.querySelector(`#${id}`);
      expect(node, `expected #${id} to be in print container`).not.toBeNull();
    }
    // The 8 dim h2 anchors come from DimensionSection (PR 3.1).
    for (const key of ALPHABETICAL_DIM_KEYS) {
      const dimNode = printContainer.querySelector(`#dim-${key}`);
      expect(dimNode, `expected #dim-${key} to be in print container`).not.toBeNull();
    }
  });

  it("no em-dashes in any rendered ToC label", () => {
    const report = makeReport();
    const { container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const toc = printContainer.querySelector('[data-testid="print-toc"]');
    expect(toc).not.toBeNull();
    if (!toc) return;
    const text = toc.textContent ?? "";
    expect(text.includes("—")).toBe(false);
    expect(text.includes("–")).toBe(false);
  });

  it("scrubs em-dashes from dim labels before rendering", () => {
    const report = makeReport();
    // Inject a dim label that contains an em-dash so we can prove the
    // ToC defensive sweep replaces it with a hyphen.
    const dirtyDims: DimensionResult[] = report.dimensions.map((d) =>
      d.key === "merchandising"
        ? { ...d, label: "Merchandising — promo health" }
        : d,
    );
    const dirtyReport: ReportPayload = { ...report, dimensions: dirtyDims };
    const { container } = render(
      <PaidReportView report={dirtyReport} activeTab="summary" />,
    );
    const printContainer = getPrintContainer(container);
    const toc = printContainer.querySelector('[data-testid="print-toc"]');
    expect(toc).not.toBeNull();
    if (!toc) return;
    const text = toc.textContent ?? "";
    expect(text.includes("—")).toBe(false);
    // PR 3.7 (refs #152): the toTitleCase helper was dropped because
    // DIMENSION_LABELS_LOOKUP now sources canonical Title Case at the
    // top of the data flow. The em-dash scrub still runs so the rest
    // of the supplied label is preserved verbatim with hyphens in
    // place of em/en-dashes.
    expect(text).toMatch(/Merchandising - promo health/);
  });
});
