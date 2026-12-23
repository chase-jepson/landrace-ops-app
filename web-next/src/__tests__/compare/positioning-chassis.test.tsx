/**
 * PR 5.1d (#219, #234): Summary tab renders the positioning chassis
 * section and the bench-absorption callout.
 *
 * The chassis section sits above the at-a-glance panels with the
 * label, rationale, and a list of defensive moats. The bench-
 * absorption callout renders below the action plan callout when
 * the backend supplies a non-empty note.
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type {
  DimensionKey,
  PositioningChassis,
  ReportPayload,
} from "@/lib/compare/report";

vi.mock("next/navigation", () => ({
  usePathname: () => "/market-scan/report/run-chassis",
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

function makeReport(opts: {
  chassis?: PositioningChassis | null;
  benchNote?: string | null;
}): ReportPayload {
  const leaderboard = Array.from({ length: 5 }, (_, i) => ({
    dispensary_id: `comp-${i}`,
    name: `Competitor ${i + 1}`,
    city: "Phoenix",
    state: "AZ",
    miles: 1 + i * 0.5,
    rank: i + 1,
    overall_score: 90 - i * 2,
    product_count: 200,
    is_home: false,
  }));
  return {
    run_id: "run-chassis",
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
    overall_score: 65,
    cohort_median: 60,
    rank: 3,
    cohort_size: 5,
    leaderboard,
    dimensions: DIM_KEYS.map((k) => ({
      key: k,
      label: k.replace(/_/g, " "),
      home_score: 65,
      cohort_median: 60,
      weight: 0.125,
      evidence: {},
    })),
    improvements: [
      {
        id: "imp-1",
        title: "Add THC% to 120 SKUs",
        action: "Pull from manufacturer COA.",
        dimension: "compliance_signals",
        estimated_impact: 4.2,
        severity: "high",
      },
    ],
    home_summary: { product_count: 1300 },
    cohort_summary: {
      cohort_size: 5,
      avg_product_count: 1340,
      median_product_count: 1340,
      max_product_count: 1500,
      unique_brand_count: 120,
      avg_brands_per_store: 35,
      category_avg: {},
    },
    headline_insights: [],
    positioning_chassis: opts.chassis ?? undefined,
    bench_absorption_note: opts.benchNote ?? null,
    effort_hours_total: opts.benchNote ? 185 : 0,
  };
}

describe("Summary tab - positioning chassis (PR 5.1d #219)", () => {
  it("renders the chassis label, rationale, and moats when supplied", () => {
    const chassis: PositioningChassis = {
      chassis: "value_volume",
      label: "Value/Volume operator",
      rationale:
        "1,300 SKUs vs cohort median 1,340, prices 32% below cohort, broad brand mix.",
      defensive_moats: [
        "Wide assortment beats single-product shopping trips",
        "Below-cohort pricing draws price-comparison shoppers",
      ],
      secondary: null,
    };
    const report = makeReport({ chassis });
    const { getAllByTestId, container } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );

    // Sections render in both screen + print Summary subtrees.
    const sections = getAllByTestId("positioning-chassis");
    expect(sections.length).toBeGreaterThanOrEqual(1);
    for (const section of sections) {
      const text = section.textContent ?? "";
      expect(text).toContain("Your positioning chassis");
      expect(text).toContain("Value/Volume operator");
      expect(text).toContain("1,300 SKUs");
      expect(text).toContain("Your moats");
      expect(text).toContain("Wide assortment");
    }
    // The chassis section sits above the "What we found" block.
    const sectionPos = (container.textContent ?? "").indexOf(
      "Your positioning chassis",
    );
    const foundPos = (container.textContent ?? "").indexOf("What we found");
    expect(sectionPos).toBeGreaterThanOrEqual(0);
    expect(foundPos).toBeGreaterThan(sectionPos);
  });

  it("hides the chassis section entirely when payload omits it", () => {
    const report = makeReport({});
    const { queryByTestId } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    expect(queryByTestId("positioning-chassis")).toBeNull();
  });

  it("hides the chassis section when payload is an empty object", () => {
    const report = makeReport({});
    // Simulate the legacy-empty-dict case the FastAPI schema defaults to.
    const degraded = {
      ...report,
      positioning_chassis: {} as Record<string, never>,
    };
    const { queryByTestId } = render(
      <PaidReportView report={degraded} activeTab="summary" />,
    );
    expect(queryByTestId("positioning-chassis")).toBeNull();
  });
});

describe("Summary tab - bench-absorption callout (PR 5.1d #234)", () => {
  it("renders the callout (screen + print) when backend supplies a note", () => {
    const note =
      "This sequence is roughly 185 hours of focused work, about 19 weeks at a steady cadence. Most actions land in the GM/owner workload at this revenue tier - pace yourself or sequence by quarter.";
    const report = makeReport({ benchNote: note });
    const { getAllByTestId } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    // Two renders: the screen Summary tab and the print Summary section.
    const callouts = getAllByTestId("bench-absorption-callout");
    expect(callouts.length).toBeGreaterThanOrEqual(1);
    for (const c of callouts) {
      expect(c.textContent ?? "").toContain("185 hours");
      expect(c.textContent ?? "").toContain("Workload reality check");
    }
  });

  it("hides the callout when backend supplies null", () => {
    const report = makeReport({ benchNote: null });
    const { queryByTestId } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    expect(queryByTestId("bench-absorption-callout")).toBeNull();
  });

  it("hides the callout when backend supplies an empty string", () => {
    const report = makeReport({ benchNote: "" });
    const { queryByTestId } = render(
      <PaidReportView report={report} activeTab="summary" />,
    );
    expect(queryByTestId("bench-absorption-callout")).toBeNull();
  });
});
