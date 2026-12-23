import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { CohortDistribution } from "@/components/compare/CohortDistribution";
import type { LeaderboardRow } from "@/lib/compare/report";

describe("CohortDistribution (iter 61 / Wave 4 #109 box-plot)", () => {
  it("renders nothing when no competitors are scored", () => {
    const { container } = render(
      <CohortDistribution
        homeScore={50}
        homeName="Home"
        leaderboard={[]}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("ignores competitors with no overall_score", () => {
    const leaderboard: LeaderboardRow[] = [
      { id: "x", name: "X", product_count: 0 },
    ];
    const { container } = render(
      <CohortDistribution
        homeScore={50}
        homeName="Home"
        leaderboard={leaderboard}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders the box-plot with cohort min/median/max + you marker", () => {
    const leaderboard: LeaderboardRow[] = [
      { id: "a", name: "Comp A", overall_score: 70 },
      { id: "b", name: "Comp B", overall_score: 45 },
      { id: "c", name: "Comp C", overall_score: 60 },
    ];
    render(
      <CohortDistribution
        homeScore={59}
        homeName="Home Store"
        leaderboard={leaderboard}
      />,
    );
    expect(screen.getByTestId("cohort-distribution")).toBeInTheDocument();
    const home = screen.getByTestId("cohort-home-marker");
    expect(home).toBeInTheDocument();
    expect(home).toHaveTextContent("You: 59");
    // Methodology footer mentions middle 50% framing.
    expect(screen.getByText(/middle 50%/i)).toBeInTheDocument();
  });

  it("renders the cohort size in the header", () => {
    const leaderboard: LeaderboardRow[] = [
      { id: "a", name: "Comp A", overall_score: 70 },
      { id: "b", name: "Comp B", overall_score: 45 },
    ];
    render(
      <CohortDistribution
        homeScore={50}
        homeName="Home"
        leaderboard={leaderboard}
      />,
    );
    expect(screen.getByText(/2 competitors scored/)).toBeInTheDocument();
  });
});
