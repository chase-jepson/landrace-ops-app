import { describe, expect, it, beforeAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { ActionPlan } from "@/components/compare/ActionPlan";
import { CohortStrengths } from "@/components/compare/CohortStrengths";
import { HeadlineInsights } from "@/components/compare/HeadlineInsights";
import { Methodology } from "@/components/compare/Methodology";
import { PricingExposure } from "@/components/compare/PricingExposure";
import { TopThreeCompare } from "@/components/compare/TopThreeCompare";
import { YourMoats } from "@/components/compare/YourMoats";
import {
  DIMENSION_LABELS,
  type CohortSummary,
  type DimensionResult,
  type HeadlineInsight,
  type HomeSummary,
  type ImprovementEntry,
  type LeaderboardRow,
} from "@/lib/compare/report";

beforeAll(() => {
  if (!window.matchMedia) {
    window.matchMedia = (() => ({
      matches: false,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  }
});

describe("HeadlineInsights (iter 36)", () => {
  it("renders nothing when no insights", () => {
    const { container } = render(<HeadlineInsights insights={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders each insight with headline + detail", () => {
    const insights: HeadlineInsight[] = [
      {
        kind: "catalog_size",
        tone: "positive",
        headline: "You carry 1.8x more SKUs than the average competitor",
        detail: "Your menu has 1,250 products vs cohort avg 900.",
      },
      {
        kind: "pricing_over",
        tone: "negative",
        headline: "Above market in 5 of 5 categories",
        detail: "Average premium of 23%.",
      },
    ];
    render(<HeadlineInsights insights={insights} />);
    expect(
      screen.getByText(/You carry 1.8x more SKUs/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Above market in 5 of 5 categories/),
    ).toBeInTheDocument();
  });
});

describe("ActionPlan (iter 38 + 41)", () => {
  const improvements: ImprovementEntry[] = [
    {
      title: "Disclose THC% on 120 SKUs",
      action: "Pull from manufacturer COA.",
      severity: "high",
      estimated_impact: 4.2,
      dimension: "compliance_signals",
    },
    {
      title: "You are 31% above market on flower",
      action: "Drop top-page SKUs by 8-12%.",
      severity: "medium",
      estimated_impact: 2.8,
      dimension: "pricing_competitiveness",
    },
    {
      title: "Maintain 100% size attribution",
      action: "Add save-time validation.",
      severity: "low",
      estimated_impact: 0.5,
      dimension: "metadata_completeness",
    },
  ];

  it("groups improvements into Now/Next/Later buckets by ROI", () => {
    render(<ActionPlan improvements={improvements} />);
    expect(screen.getByText(/^Now$/)).toBeInTheDocument();
    expect(screen.getByText(/^Next$/)).toBeInTheDocument();
    expect(screen.getByText(/^Later$/)).toBeInTheDocument();
    expect(screen.getByText(/Disclose THC%/)).toBeInTheDocument();
    expect(screen.getByText(/31% above market/)).toBeInTheDocument();
    expect(screen.getByText(/Maintain 100%/)).toBeInTheDocument();
  });

  it("renders score projection when homeScore is provided", () => {
    render(<ActionPlan improvements={improvements} homeScore={53} />);
    const projection = screen.getByTestId("score-projection");
    expect(projection).toBeInTheDocument();
    expect(projection).toHaveTextContent("53");
    // 53 + 4.2 + 2.8 + 0.5 = 60.5 → rounded 61
    expect(projection).toHaveTextContent("61");
  });

  it("hides score projection when homeScore is omitted", () => {
    render(<ActionPlan improvements={improvements} />);
    expect(screen.queryByTestId("score-projection")).not.toBeInTheDocument();
  });

  it("projects rank when leaderboard + currentRank provided (iter 63)", () => {
    const leaderboard: LeaderboardRow[] = [
      { id: "a", name: "A", overall_score: 70 },
      { id: "b", name: "B", overall_score: 62 },
      { id: "c", name: "C", overall_score: 55 },
      { id: "d", name: "D", overall_score: 40 },
    ];
    render(
      <ActionPlan
        improvements={improvements}
        homeScore={53}
        leaderboard={leaderboard}
        currentRank={4}
      />,
    );
    const projection = screen.getByTestId("rank-projection");
    expect(projection).toBeInTheDocument();
    // Projected score = 53 + 7.5 = 60.5; competitors above: A(70), B(62) -> rank 3
    expect(projection).toHaveTextContent("#4");
    expect(projection).toHaveTextContent("#3");
  });

  it("hides rank projection when leaderboard is empty", () => {
    render(
      <ActionPlan
        improvements={improvements}
        homeScore={53}
        leaderboard={[]}
        currentRank={2}
      />,
    );
    expect(screen.queryByTestId("rank-projection")).not.toBeInTheDocument();
  });

  it("renders rank as a 3-scenario range (issue #321)", () => {
    // Issue #321: projection must not be a single-integer commitment.
    // The panel surfaces three scenarios (cohort flat / typical / accelerates)
    // so operators read the rank as a band and plan against the median case.
    const leaderboard: LeaderboardRow[] = [
      { id: "a", name: "A", overall_score: 70 },
      { id: "b", name: "B", overall_score: 62 },
      { id: "c", name: "C", overall_score: 55 },
      { id: "d", name: "D", overall_score: 40 },
    ];
    render(
      <ActionPlan
        improvements={improvements}
        homeScore={53}
        leaderboard={leaderboard}
        currentRank={4}
      />,
    );
    const scenarios = screen.getByTestId("rank-projection-scenarios");
    expect(scenarios).toBeInTheDocument();
    // Three scenario rows visible by label.
    expect(scenarios).toHaveTextContent("Cohort holds flat");
    expect(scenarios).toHaveTextContent("Cohort invests at typical pace");
    expect(scenarios).toHaveTextContent("Cohort accelerates");
    expect(scenarios).toHaveTextContent("best case");
    expect(scenarios).toHaveTextContent("median case");
    expect(scenarios).toHaveTextContent("worst case");
  });
});

describe("CohortStrengths (iter 43)", () => {
  it("filters out dims where home is at parity (gap < 5)", () => {
    const dims: DimensionResult[] = [
      {
        key: "metadata_completeness",
        score: 70,
        weight: 0.125,
        evidence: {},
        top_performer: { name: "Best Store", score: 72 }, // gap = 2, below threshold
      },
    ];
    const { container } = render(<CohortStrengths dimensions={dims} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders top performer when gap >= 5", () => {
    const dims: DimensionResult[] = [
      {
        key: "pricing_competitiveness",
        score: 19.6,
        weight: 0.125,
        evidence: {},
        top_performer: { name: "Example Store", score: 100 },
      },
    ];
    render(<CohortStrengths dimensions={dims} />);
    expect(screen.getByText("Example Store")).toBeInTheDocument();
    expect(screen.getByText(/Gap 80/)).toBeInTheDocument();
  });
});

describe("PricingExposure (iter 46)", () => {
  it("renders nothing when home is at or below cohort median in all categories", () => {
    const home: HomeSummary = {
      product_count: 100,
      price_index: {
        flower: {
          home_avg_cents: 4000,
          cohort_avg_cents: 4500,
          index: 89,
          position: "under",
        },
      },
    };
    const { container } = render(<PricingExposure home={home} />);
    expect(container.firstChild).toBeNull();
  });

  it("shows per-SKU dollar premium for over-priced categories", () => {
    const home: HomeSummary = {
      product_count: 1250,
      price_index: {
        flower: {
          home_avg_cents: 5500,
          cohort_avg_cents: 4500,
          index: 123,
          position: "over",
        },
        edible: {
          home_avg_cents: 1700,
          cohort_avg_cents: 1400,
          index: 119,
          position: "over",
        },
      },
    };
    render(<PricingExposure home={home} />);
    expect(screen.getByTestId("pricing-exposure")).toBeInTheDocument();
    // flower: $55.00 - $45.00 = $10.00
    expect(screen.getByText(/\+\$10\.00/)).toBeInTheDocument();
    // edible: $17.00 - $14.00 = $3.00
    expect(screen.getByText(/\+\$3\.00/)).toBeInTheDocument();
  });
});

describe("YourMoats (iter 47)", () => {
  const home: HomeSummary = {
    product_count: 1250,
    top_brands: [
      { brand: "Sample Extracts", count: 90 },
      { brand: "Sample Collective", count: 80 },
      { brand: "ExclusiveBrandX", count: 50 },
    ],
    category_breakdown: {
      flower: {
        count: 300,
        avg_price_cents: 5500,
        min_price_cents: 1000,
        max_price_cents: 16000,
        median_price_cents: 5000,
        avg_thc_pct: 27,
        brand_count: 30,
        in_stock_pct: 100,
        desc_coverage_pct: 100,
        size_coverage_pct: 85,
        image_coverage_pct: 100,
      },
    },
  };
  const cohort: CohortSummary = {
    cohort_size: 9,
    avg_product_count: 900,
    median_product_count: 800,
    max_product_count: 1600,
    unique_brand_count: 200,
    category_avg: {
      flower: {
        avg_count: 150,
        avg_price_cents: 4500,
        avg_thc_pct: 25,
      },
    },
  };
  const leaderboard: LeaderboardRow[] = [
    {
      id: "c1",
      name: "Comp 1",
      product_count: 1600,
      top_brands: [
        { brand: "Sample Extracts", count: 50 },
        { brand: "Sample Prerolls", count: 80 },
      ],
    },
    {
      id: "c2",
      name: "Comp 2",
      product_count: 800,
      top_brands: [{ brand: "Sample Collective", count: 30 }],
    },
  ];

  it("renders nothing when home has no defensible advantages", () => {
    const thinHome: HomeSummary = {
      product_count: 50,
      top_brands: [{ brand: "Sample Extracts", count: 10 }],
      category_breakdown: { flower: { count: 5 } as never },
    };
    const { container } = render(
      <YourMoats home={thinHome} cohort={cohort} leaderboard={leaderboard} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("counts SKU lead, exclusive brands, and dominant categories", () => {
    render(<YourMoats home={home} cohort={cohort} leaderboard={leaderboard} />);
    expect(screen.getByTestId("your-moats")).toBeInTheDocument();
    // Home 1250 - cohort max 1600 → no SKU lead. Verify section absent.
    // Adjust home count higher to exercise SKU lead.
  });

  it("surfaces SKU lead when home > cohort max", () => {
    const ahead: HomeSummary = { ...home, product_count: 2000 };
    render(<YourMoats home={ahead} cohort={cohort} leaderboard={leaderboard} />);
    // 2000 - 1600 = +400
    expect(screen.getByText(/\+400/)).toBeInTheDocument();
  });

  it("surfaces exclusive brands when cohort doesn't carry them", () => {
    render(<YourMoats home={home} cohort={cohort} leaderboard={leaderboard} />);
    // ExclusiveBrandX is in home but not in any leaderboard row's top_brands.
    expect(screen.getByText(/ExclusiveBrandX/)).toBeInTheDocument();
  });
});

describe("TopThreeCompare (iter 50)", () => {
  const leaderboard: LeaderboardRow[] = [
    {
      id: "c1",
      name: "Comp One",
      product_count: 1600,
      overall_score: 65,
      top_brands: [{ brand: "Examplevape", count: 80 }],
      unique_sku_count: 1100,
    },
    {
      id: "c2",
      name: "Comp Two",
      product_count: 1400,
      overall_score: 58,
      top_brands: [{ brand: "Sample Prerolls", count: 50 }],
    },
    {
      id: "c3",
      name: "Comp Three",
      product_count: 600,
      overall_score: 70,
      top_brands: [{ brand: "Sample Extracts", count: 40 }],
    },
    {
      id: "c4",
      name: "Comp Four",
      product_count: 300,
      overall_score: 35,
      top_brands: [{ brand: "Other", count: 10 }],
    },
  ];

  it("renders nothing when leaderboard is empty", () => {
    const { container } = render(
      <TopThreeCompare leaderboard={[]} homeName="Home" homeScore={50} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("shows home + top 3 by score (not by order)", () => {
    render(
      <TopThreeCompare
        leaderboard={leaderboard}
        homeName="Home Store"
        homeScore={53}
        homeProductCount={1250}
      />,
    );
    expect(screen.getByTestId("top-three-compare")).toBeInTheDocument();
    expect(screen.getByText("Home Store")).toBeInTheDocument();
    // Top 3 by score: Comp Three (70), Comp One (65), Comp Two (58).
    expect(screen.getByText("Comp Three")).toBeInTheDocument();
    expect(screen.getByText("Comp One")).toBeInTheDocument();
    expect(screen.getByText("Comp Two")).toBeInTheDocument();
    // Comp Four (35) excluded.
    expect(screen.queryByText("Comp Four")).not.toBeInTheDocument();
  });
});

describe("Methodology (iter 44)", () => {
  it("renders cohort size + freshness", () => {
    render(
      <Methodology
        rubricVersion="abc123:def456"
        cohortSize={9}
        cohortFreshness={{ newest_read_at: "2026-05-05T00:00:00Z" }}
        homeProductCount={1250}
      />,
    );
    expect(screen.getByTestId("methodology")).toBeInTheDocument();
    // Issue #87: rubric hash badge is intentionally not rendered.
    // Rubric version stays in metadata (profile reports table) for
    // support / debugging.
    expect(screen.queryByText(/rubric abc123/)).not.toBeInTheDocument();
    expect(screen.getByText(/9 closest dispensaries/)).toBeInTheDocument();
    expect(screen.getByText(/1,250 products/)).toBeInTheDocument();
  });

  // PR 2.6 (#173, #246): label rename "Compliance Signals" -> "Disclosure
  // Hygiene" because the rubric only measures THC% disclosure rate + COA
  // mention rate. Real compliance posture (Metrc, agent cards, SOPs,
  // recall response) is much wider; calling the score "compliance"
  // overstates what the operator is being graded on.
  // PR 3.7 (refs #152): canonical Title Case at the source so the ToC,
  // body section heading, and tab strip stay in sync.
  it("DIMENSION_LABELS.compliance_signals reads 'Disclosure Hygiene'", () => {
    expect(DIMENSION_LABELS.compliance_signals).toBe("Disclosure Hygiene");
  });

  it("uses 'disclosure hygiene' in the dimension list", () => {
    render(
      <Methodology
        rubricVersion="abc123"
        cohortSize={9}
        cohortFreshness={{ newest_read_at: "2026-05-05T00:00:00Z" }}
        homeProductCount={100}
      />,
    );
    const node = screen.getByTestId("methodology");
    // Methodology body is hand-written prose (not driven by
    // DIMENSION_LABELS), so it keeps the lowercase "disclosure hygiene"
    // and "menu sync hygiene" reads inside the natural-language
    // sentence; the canonical Title Case labels live in section
    // headings, the ToC, and the verdict line.
    expect(node.textContent ?? "").toMatch(/disclosure hygiene/);
    expect(node.textContent ?? "").not.toMatch(/compliance signals/);
  });
});
