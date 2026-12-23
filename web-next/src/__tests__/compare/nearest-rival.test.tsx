import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { NearestRivalView } from "@/components/compare/NearestRivalView";
import type { HomeSummary, LeaderboardRow } from "@/lib/compare/report";

const home: HomeSummary = {
  product_count: 1250,
  category_breakdown: {
    flower: { count: 339 } as never,
    vape: { count: 250 } as never,
    edible: { count: 100 } as never,
  },
};

const leaderboard: LeaderboardRow[] = [
  {
    id: "rival",
    name: "Closest Comp",
    miles: 0.4,
    overall_score: 60,
    product_count: 1100,
    category_breakdown: {
      flower: { count: 200 } as never,
      vape: { count: 300 } as never,
      edible: { count: 50 } as never,
    },
  },
  {
    id: "far",
    name: "Far Comp",
    miles: 5.5,
    overall_score: 70,
    product_count: 1800,
    category_breakdown: {
      flower: { count: 400 } as never,
    },
  },
];

describe("NearestRivalView (iter 58)", () => {
  it("renders nothing when leaderboard has no usable rows", () => {
    const { container } = render(
      <NearestRivalView
        home={home}
        homeName="Home"
        homeScore={59}
        leaderboard={[]}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("picks the single nearest competitor (not the highest scorer)", () => {
    render(
      <NearestRivalView
        home={home}
        homeName="Home Store"
        homeScore={59.1}
        leaderboard={leaderboard}
      />,
    );
    expect(screen.getByTestId("nearest-rival-view")).toBeInTheDocument();
    expect(screen.getAllByText(/Closest Comp/).length).toBeGreaterThan(0);
    // Far Comp must NOT be the headline rival.
    expect(screen.getByText(/0\.4 miles away/)).toBeInTheDocument();
    expect(screen.queryByText(/Far Comp/)).not.toBeInTheDocument();
  });

  it("renders SKU lead delta in the stat strip", () => {
    render(
      <NearestRivalView
        home={home}
        homeName="Home Store"
        homeScore={59.1}
        leaderboard={leaderboard}
      />,
    );
    // 1250 - 1100 = +150
    expect(screen.getByText(/\+150/)).toBeInTheDocument();
  });

  it("renders per-category gap row with positive gap on flower", () => {
    render(
      <NearestRivalView
        home={home}
        homeName="Home Store"
        homeScore={59.1}
        leaderboard={leaderboard}
      />,
    );
    // home flower 339 - rival flower 200 = +139
    expect(screen.getByText(/\+139/)).toBeInTheDocument();
    // home vape 250 - rival vape 300 = -50
    expect(screen.getByText(/-50/)).toBeInTheDocument();
  });

  it("does not render when no category overlap exists", () => {
    const thinHome: HomeSummary = { product_count: 100 };
    const thinLeaderboard: LeaderboardRow[] = [
      {
        id: "rival",
        name: "Rival",
        miles: 0.5,
        product_count: 50,
      },
    ];
    const { container } = render(
      <NearestRivalView
        home={thinHome}
        homeName="Home"
        homeScore={50}
        leaderboard={thinLeaderboard}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});
