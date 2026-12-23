import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

// Next.js navigation mock, TabBar + any Link usage inside components under
// test need usePathname/useSearchParams + a Link stub.
const searchParamsMock = vi.fn(() => new URLSearchParams(""));
const pathnameMock = vi.fn(() => "/market-scan/report/abc");
vi.mock("next/navigation", () => ({
  usePathname: () => pathnameMock(),
  useSearchParams: () => searchParamsMock(),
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

import { ScoreGauge } from "@/components/compare/ScoreGauge";
import { LeaderboardTable } from "@/components/compare/LeaderboardTable";
import { DimensionCard } from "@/components/compare/DimensionCard";
import { ImprovementCard } from "@/components/compare/ImprovementCard";
import { TabBar } from "@/components/compare/TabBar";
import type {
  DimensionResult,
  ImprovementEntry,
  LeaderboardRow,
} from "@/lib/compare/report";

function makeRow(overrides: Partial<LeaderboardRow>): LeaderboardRow {
  return {
    dispensary_id: "disp-1",
    name: "Competitor A",
    city: "Los Angeles",
    state: "CA",
    rank: 5,
    overall_score: 71.4,
    dim_scores: {
      metadata_completeness: 70,
      content_quality: 72,
      pricing_competitiveness: 70,
      polish_hygiene: 75,
      catalog_breadth: 68,
      freshness_activity: 66,
      merchandising: 74,
      compliance_signals: 80,
    },
    is_home: false,
    ...overrides,
  };
}

beforeEach(() => {
  searchParamsMock.mockReturnValue(new URLSearchParams(""));
  pathnameMock.mockReturnValue("/market-scan/report/abc");
});

describe("ScoreGauge", () => {
  it("renders rounded score number", () => {
    render(<ScoreGauge score={72.6} />);
    expect(screen.getByText("73")).toBeInTheDocument();
  });

  it("sets the neutral fill width to score percent when no cohort median is given", () => {
    const { getByTestId } = render(<ScoreGauge score={42} />);
    const fill = getByTestId("score-gauge-fill-neutral") as HTMLDivElement;
    expect(fill.style.width).toBe("42%");
  });

  it("renders the mint fill segment for scores above the cohort median (#66)", () => {
    const { getByTestId } = render(
      <ScoreGauge score={70} cohortMedian={50} />,
    );
    const mint = getByTestId("score-gauge-fill") as HTMLDivElement;
    // Mint segment starts at the median and runs to the score.
    expect(mint.style.left).toBe("50%");
    expect(mint.style.width).toBe("20%");
  });

  it("renders cohort-median marker when provided", () => {
    const { queryByTestId } = render(
      <ScoreGauge score={80} cohortMedian={65} />,
    );
    expect(queryByTestId("score-gauge-median")).not.toBeNull();
  });

  it("omits cohort-median marker when not provided", () => {
    const { queryByTestId } = render(<ScoreGauge score={80} />);
    expect(queryByTestId("score-gauge-median")).toBeNull();
  });
});

describe("LeaderboardTable", () => {
  const rows: LeaderboardRow[] = [
    makeRow({ dispensary_id: "home", name: "Home Store", rank: 3, is_home: true, overall_score: 72 }),
    makeRow({ dispensary_id: "c1", name: "Alpha Co", rank: 1, overall_score: 91 }),
    makeRow({ dispensary_id: "c2", name: "Zeta Co", rank: 2, overall_score: 85 }),
  ];

  it("sorts by rank ASC by default", () => {
    const { container } = render(<LeaderboardTable rows={rows} />);
    const bodyRows = container.querySelectorAll("tbody tr");
    expect(bodyRows[0].getAttribute("data-rank")).toBe("1");
    expect(bodyRows[1].getAttribute("data-rank")).toBe("2");
    expect(bodyRows[2].getAttribute("data-rank")).toBe("3");
  });

  it("sorts by name ASC when Dispensary header clicked", () => {
    const { container, getByTestId } = render(
      <LeaderboardTable rows={rows} />,
    );
    fireEvent.click(getByTestId("sort-name"));
    const bodyRows = container.querySelectorAll("tbody tr td:nth-child(2)");
    // First cell contains the name via an inner span. Just assert Alpha comes first.
    expect(bodyRows[0].textContent).toContain("Alpha Co");
  });

  it("renders home-dot on the home row and mint left border on rank=1", () => {
    const { getByTestId, container } = render(
      <LeaderboardTable rows={rows} />,
    );
    expect(getByTestId("home-dot")).toBeInTheDocument();
    const rankOneRow = container.querySelector('tbody tr[data-rank="1"]');
    expect(rankOneRow?.className ?? "").toMatch(/border-l-2 border-l-mint/);
  });

  it("preserves canonical row.rank when the user sorts by another column (#210)", () => {
    // Simulate sorting by miles (or any non-rank column). The displayed
    // `#N` must still be the score-based row.rank so the leaderboard
    // matches the exec summary's "Ranked #5 of 10". Before PR 3.5 the
    // chain was `row.rank ?? row._idx ?? i + 1` and an `_idx` collision
    // could re-number rows by their position in the current sort.
    const milesRows: LeaderboardRow[] = [
      makeRow({ dispensary_id: "near", name: "Near Co", rank: 7, miles: 0.8, overall_score: 60 }),
      makeRow({ dispensary_id: "mid", name: "Mid Co", rank: 2, miles: 1.5, overall_score: 84 }),
      makeRow({ dispensary_id: "far", name: "Far Co", rank: 4, miles: 3.4, overall_score: 73 }),
    ];
    const { container, getByTestId } = render(<LeaderboardTable rows={milesRows} />);
    fireEvent.click(getByTestId("sort-miles"));
    const bodyRows = container.querySelectorAll("tbody tr");
    const ranks = Array.from(bodyRows).map((r) => r.getAttribute("data-rank"));
    // Rank cells, in document order, must reflect the canonical score
    // rank, not the positional index of the miles-sorted list.
    expect(ranks).toEqual(expect.arrayContaining(["7", "2", "4"]));
    expect(ranks).not.toEqual(["1", "2", "3"]);
  });
});

describe("DimensionCard", () => {
  const dim: DimensionResult = {
    key: "content_quality",
    label: "Content quality",
    home_score: 78,
    cohort_median: 65,
    top_performer: { name: "Best Dispensary", score: 92 },
    weight: 0.23,
    evidence: {},
  };

  it("renders label, home score, cohort median, and top performer", () => {
    render(<DimensionCard dimension={dim} />);
    expect(screen.getByText("Content quality")).toBeInTheDocument();
    expect(screen.getByText("78")).toBeInTheDocument(); // home score
    expect(screen.getByText("65")).toBeInTheDocument(); // cohort median value cell
    expect(
      screen.getByText((content) => content.includes("Best Dispensary")),
    ).toBeInTheDocument();
  });

  it("freshness panel makes no live-menu claim (#169)", () => {
    const freshnessDim: DimensionResult = {
      key: "freshness_activity",
      label: "Menu Sync Hygiene",
      home_score: 60,
      cohort_median: 55,
      top_performer: { name: "Best Dispensary", score: 90 },
      weight: 0.1,
      evidence: {
        instock_ratio: 1.0,
        age_hours: 0.5,
      },
    };
    const { container } = render(<DimensionCard dimension={freshnessDim} />);
    expect(container.textContent).not.toMatch(/Menu last updated/i);
    // The in-stock claim must be paired with a "from the menu file" caveat
    // so we don't imply a live POS feed.
    expect(container.textContent).toMatch(/100% of SKUs in stock/);
    expect(container.textContent).toMatch(/from the menu file, not verified live/i);
  });

  // PR 5.2 (#168): pricing sign convention. Backend now writes
  // avg_delta_pct_vs_cohort where positive = home is more expensive than
  // cohort, negative = home is cheaper. The card copy must match.
  describe("PR 5.2 (#168): pricing avg_delta_pct sign convention", () => {
    it("renders 'more expensive' when avg_delta_pct_vs_cohort is positive", () => {
      const pricingDim: DimensionResult = {
        key: "pricing_competitiveness",
        label: "Pricing competitiveness",
        home_score: 35,
        cohort_median: 50,
        top_performer: { name: "Best", score: 70 },
        weight: 0.125,
        evidence: {
          avg_delta_pct_vs_cohort: 12.3,
          matched_product_count: 50,
          cohort_size: 10,
        },
      };
      const { container } = render(<DimensionCard dimension={pricingDim} />);
      expect(container.textContent).toMatch(
        /12\.3% more expensive than cohort/,
      );
      expect(container.textContent).not.toMatch(/12\.3% cheaper/);
    });

    it("renders 'cheaper' when avg_delta_pct_vs_cohort is negative", () => {
      const pricingDim: DimensionResult = {
        key: "pricing_competitiveness",
        label: "Pricing competitiveness",
        home_score: 35,
        cohort_median: 50,
        top_performer: { name: "Best", score: 70 },
        weight: 0.125,
        evidence: {
          avg_delta_pct_vs_cohort: -16.8,
          matched_product_count: 50,
          cohort_size: 10,
        },
      };
      const { container } = render(<DimensionCard dimension={pricingDim} />);
      expect(container.textContent).toMatch(/16\.8% cheaper than cohort/);
      expect(container.textContent).not.toMatch(/16\.8% more expensive/);
    });

    it("flips the sign for legacy avg_delta_pct payloads (positive = cheaper)", () => {
      // Legacy backend wrote avg_delta_pct positive when home was cheaper.
      // The card has to read that as "cheaper" too, not "more expensive."
      const legacyDim: DimensionResult = {
        key: "pricing_competitiveness",
        label: "Pricing competitiveness",
        home_score: 35,
        cohort_median: 50,
        top_performer: { name: "Best", score: 70 },
        weight: 0.125,
        evidence: {
          avg_delta_pct: 16.8, // legacy: positive = cheaper
          matched_product_count: 50,
          cohort_size: 10,
        },
      };
      const { container } = render(<DimensionCard dimension={legacyDim} />);
      expect(container.textContent).toMatch(/16\.8% cheaper than cohort/);
    });
  });

});

describe("ImprovementCard", () => {
  it("renders legacy entry shape (Phase 32 backwards-compat)", () => {
    const entry: ImprovementEntry = {
      id: "imp-1",
      headline: "Add product descriptions to 40 flower SKUs",
      dimension: "content_quality",
      uplift_points: 4.2,
      overall_impact: 1.8,
      effort_label: "~2 hours of work",
    };
    const { container } = render(<ImprovementCard entry={entry} />);
    expect(
      screen.getByText("Add product descriptions to 40 flower SKUs"),
    ).toBeInTheDocument();
    expect(container.textContent).toContain("+1.8 pts overall");
    expect(container.textContent).toContain("~2 hours of work");
  });

  it("renders new shape from improvements.py (issue #51)", () => {
    const entry: ImprovementEntry = {
      title: "Add product weights to 1250 SKUs",
      observation: "100% of your products are missing weight data.",
      action: "Map your POS weight field into your menu so the spec shows.",
      dimension: "metadata_completeness",
      estimated_impact: 12.3,
      severity: "high",
    };
    const { container } = render(<ImprovementCard entry={entry} />);
    expect(
      screen.getByText("Add product weights to 1250 SKUs"),
    ).toBeInTheDocument();
    expect(container.textContent).toContain(
      "100% of your products are missing weight data.",
    );
    // Issue #57: "Do this:" was the casual label; rewritten to read as
    // a deliverable-grade analyst recommendation.
    expect(container.textContent).toContain("Recommended action:");
    expect(container.textContent).toContain("+12.3 pts overall");
    // Issue #65: severity badge labels normalized so "High" matches the
    // documented tier (>= 2.0 pts overall or compliance gap).
    expect(container.textContent).toContain("High");
  });

  it("derives effort label from dimension when entry has none (iter 59)", () => {
    const entry: ImprovementEntry = {
      title: "Disclose THC% on 120 SKUs",
      action: "Pull from manufacturer COA.",
      dimension: "compliance_signals",
      estimated_impact: 4.2,
      severity: "high",
    };
    const { container } = render(<ImprovementCard entry={entry} />);
    expect(container.textContent).toContain("Effort:");
    // PR 4.2 (#157, #221) + Issue #286: owner copy points to the real
    // seats from the store org chart. For
    // compliance_signals the actions are receiving/inventory work
    // (pull THC% from manufacturer COAs into the POS, upload COA PDFs
    // to the menu CDN) so the owner is BoH Lead + Inventory Manager,
    // not "Compliance Manager" (which is Metrc / agent cards / SOPs).
    expect(container.textContent).toContain("BoH Lead");
    expect(container.textContent).toContain("Inventory Manager");
    // The legacy "Catalog data hygiene" string from PR 2.6 (#173) is
    // gone now that owner labels reference real org-chart seats.
    expect(container.textContent).not.toContain("Catalog data hygiene");
  });

  it("prefers backend effort_label over derived effort", () => {
    const entry: ImprovementEntry = {
      title: "Test",
      effort_label: "explicit backend label",
      dimension: "compliance_signals",
    };
    const { container } = render(<ImprovementCard entry={entry} />);
    expect(container.textContent).toContain("explicit backend label");
    // Issue #85: when the backend ships an explicit effort_label, we
    // bypass the per-dimension Effort/Owner split and render the label
    // verbatim (still prefixed with "Effort:" so the field is scannable).
    expect(container.textContent).not.toContain("Owner:");
    // PR 4.2 (#157, #221): the first-checkpoint subtitle is suppressed
    // for legacy effort_label reports so we do not retro-fit a cadence
    // we did not pick.
    expect(container.textContent).not.toContain("First checkpoint:");
  });

  // PR 4.2 (#157, #221): owner labels now reference real seats from the
  // store org chart, and each card carries a
  // first checkpoint.
  it("renders Buyer owner for pricing card (#157, #221)", () => {
    const entry: ImprovementEntry = {
      title: "Reprice 200 underpriced SKUs",
      action: "Audit basket pricing against market median.",
      dimension: "pricing_competitiveness",
      estimated_impact: 1.4,
      severity: "medium",
    };
    const { container } = render(<ImprovementCard entry={entry} />);
    expect(container.textContent).toContain("Owner:");
    expect(container.textContent).toContain("Buyer");
    // Cross-functional pricing items keep the GM weekly walk in the
    // owner string so the action does not stall waiting for sign-off.
    expect(container.textContent).toContain("with GM weekly walk");
    // Legacy "Pricing leadership review" copy is gone.
    expect(container.textContent).not.toContain("Pricing leadership review");
  });

  it("renders the first-checkpoint subtitle for derived-effort cards (#157, #221)", () => {
    const entry: ImprovementEntry = {
      title: "Add 47 missing weights",
      action: "Backfill from POS receiving manifests.",
      dimension: "metadata_completeness",
      estimated_impact: 0.8,
      severity: "low",
    };
    const { getByTestId } = render(<ImprovementCard entry={entry} />);
    const checkpoint = getByTestId("improvement-checkpoint");
    // 1-2 week durations get the week-1 checkpoint
    // cadence.
    expect(checkpoint.textContent).toBe("First checkpoint: end of week 1");
  });

  it("uses week-2 checkpoint for multi-week dimensions (#157, #221)", () => {
    const entry: ImprovementEntry = {
      title: "Pick up 3 missing brands",
      action: "Outreach to top SKUs in cohort.",
      dimension: "merchandising",
      estimated_impact: 2.1,
      severity: "high",
    };
    const { getByTestId } = render(<ImprovementCard entry={entry} />);
    const checkpoint = getByTestId("improvement-checkpoint");
    expect(checkpoint.textContent).toBe("First checkpoint: end of week 2");
  });

  it("renders BoH owner (not Compliance Manager, not data hygiene) for disclosure cards (#157, #221, #286)", () => {
    const entry: ImprovementEntry = {
      title: "Disclose THC% on 120 SKUs",
      action: "Pull from manufacturer COA.",
      dimension: "compliance_signals",
      estimated_impact: 4.2,
      severity: "high",
    };
    const { container } = render(<ImprovementCard entry={entry} />);
    // Issue #286: owner moved off "Compliance Manager" because the
    // actions are receiving/inventory work, not regulatory compliance.
    expect(container.textContent).toContain("BoH Lead");
    expect(container.textContent).not.toContain("Compliance Manager");
    expect(container.textContent).not.toContain("Catalog data hygiene");
  });
});

describe("TabBar", () => {
  const tabs = [
    { id: "leaderboard", label: "Leaderboard" },
    { id: "breakdown", label: "Breakdown" },
    { id: "improvements", label: "Improvements" },
  ];

  it("marks default tab active when no ?tab param present", () => {
    searchParamsMock.mockReturnValue(new URLSearchParams(""));
    const { getByTestId } = render(
      <TabBar tabs={tabs} defaultTab="leaderboard" />,
    );
    expect(getByTestId("tab-leaderboard").getAttribute("data-active")).toBe(
      "true",
    );
    expect(getByTestId("tab-breakdown").getAttribute("data-active")).toBe(
      "false",
    );
  });

  it("marks tab from ?tab search param as active and renders correct hrefs", () => {
    searchParamsMock.mockReturnValue(new URLSearchParams("tab=breakdown"));
    const { getByTestId } = render(
      <TabBar tabs={tabs} defaultTab="leaderboard" />,
    );
    expect(getByTestId("tab-breakdown").getAttribute("data-active")).toBe(
      "true",
    );
    const leaderboardHref = getByTestId("tab-leaderboard").getAttribute("href");
    const improvementsHref = getByTestId("tab-improvements").getAttribute(
      "href",
    );
    expect(leaderboardHref).toContain("tab=leaderboard");
    expect(improvementsHref).toContain("tab=improvements");
    // Both hrefs start with the route pathname
    expect(leaderboardHref?.startsWith("/market-scan/report/abc")).toBe(true);
  });
});

