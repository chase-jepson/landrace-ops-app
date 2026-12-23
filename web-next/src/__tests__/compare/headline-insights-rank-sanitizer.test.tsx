import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HeadlineInsights } from "@/components/compare/HeadlineInsights";
import type { HeadlineInsight } from "@/lib/compare/report";

describe("HeadlineInsights rank sanitizer (PR 5.9, #281)", () => {
  it("rewords the impossible '#N of M' combo where N > M", () => {
    const insights: HeadlineInsight[] = [
      {
        kind: "rank",
        tone: "negative",
        headline: "You rank #10 of 9 in your local cohort",
        detail:
          "Overall menu score of 35 sits in the bottom quartile - the improvement cards below name the fastest paths to climb.",
      },
    ];
    render(<HeadlineInsights insights={insights} />);
    // The impossible "#10 of 9" must not reach the DOM.
    expect(screen.queryByText(/#10 of 9/)).toBeNull();
    // The reframed copy keeps the 9 denominator but flips the position.
    expect(
      screen.getByText(/below every one of the 9 cohort competitors/i),
    ).toBeInTheDocument();
  });

  it("passes through valid rank headlines unchanged", () => {
    const insights: HeadlineInsight[] = [
      {
        kind: "rank",
        tone: "neutral",
        headline: "You rank #6 of 10 - 15.2 points behind the leader",
        detail: "Solid mid-pack.",
      },
    ];
    render(<HeadlineInsights insights={insights} />);
    expect(
      screen.getByText(/You rank #6 of 10 - 15\.2 points behind the leader/),
    ).toBeInTheDocument();
  });

  it("leaves non-rank insights untouched even if their headline mentions a number", () => {
    const insights: HeadlineInsight[] = [
      {
        kind: "catalog_size",
        tone: "negative",
        headline: "Your catalog is 40% smaller than competitors",
        detail: "You list 300 products vs a cohort median of 500.",
      },
    ];
    render(<HeadlineInsights insights={insights} />);
    expect(
      screen.getByText(/Your catalog is 40% smaller than competitors/),
    ).toBeInTheDocument();
  });
});
