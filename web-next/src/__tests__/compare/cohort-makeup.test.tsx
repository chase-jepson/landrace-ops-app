import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import {
  computeCohortMakeup,
  formatCohortMakeup,
} from "@/lib/compare/cohort-makeup";
import { LeaderboardTable } from "@/components/compare/LeaderboardTable";
import type { LeaderboardRow } from "@/lib/compare/report";

// PR 1.3 (#180, #183, #184): the cohort can include cross-state competitors
// because nearest-neighbor selection ignores state borders. The report needs
// to surface that mix so operators do not read same-state implications into
// scores that span states.

describe("computeCohortMakeup", () => {
  it("returns same-state breakdown without isMixed flag", () => {
    const rows: LeaderboardRow[] = Array.from({ length: 10 }, (_, i) => ({
      id: `r${i}`,
      name: `Store ${i}`,
      state: "NJ",
      miles: 1 + i,
    }));
    const makeup = computeCohortMakeup(rows);
    expect(makeup.breakdown).toEqual([{ state: "NJ", count: 10 }]);
    expect(makeup.isMixed).toBe(false);
    expect(makeup.maxMiles).toBe(10);
  });

  it("returns cross-state breakdown ordered by count desc when mixed", () => {
    const rows: LeaderboardRow[] = [
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `nj${i}`,
        name: `NJ Store ${i}`,
        state: "NJ",
        miles: i + 1,
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `ny${i}`,
        name: `NY Store ${i}`,
        state: "NY",
        miles: 6 + i,
      })),
    ];
    const makeup = computeCohortMakeup(rows);
    expect(makeup.isMixed).toBe(true);
    expect(makeup.breakdown).toHaveLength(2);
    // 5 + 5 tie - homeState (passed second) wins, but here no home state
    // is passed so order is stable insertion.
    const counts = makeup.breakdown.map((b) => b.count);
    expect(counts).toEqual([5, 5]);
    expect(makeup.maxMiles).toBe(10);
  });

  it("orders three-state cohort by count desc", () => {
    const rows: LeaderboardRow[] = [
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `ca${i}`,
        name: `CA ${i}`,
        state: "CA",
        miles: 5 + i,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        id: `nv${i}`,
        name: `NV ${i}`,
        state: "NV",
        miles: 10 + i,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        id: `or${i}`,
        name: `OR ${i}`,
        state: "OR",
        miles: 20 + i * 10,
      })),
    ];
    const makeup = computeCohortMakeup(rows);
    expect(makeup.isMixed).toBe(true);
    expect(makeup.breakdown[0]).toEqual({ state: "CA", count: 4 });
    // The remaining two tied at 3 - order is stable insertion.
    expect(makeup.breakdown.slice(1).map((b) => b.state).sort()).toEqual([
      "NV",
      "OR",
    ]);
    expect(makeup.maxMiles).toBe(40);
  });

  it("places home state first when provided, then others by count desc", () => {
    const rows: LeaderboardRow[] = [
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `ny${i}`,
        name: `NY ${i}`,
        state: "NY",
        miles: i + 1,
      })),
      ...Array.from({ length: 2 }, (_, i) => ({
        id: `nj${i}`,
        name: `NJ ${i}`,
        state: "NJ",
        miles: 7 + i,
      })),
    ];
    // Home is in NJ even though majority of cohort is NY.
    const makeup = computeCohortMakeup(rows, "NJ");
    expect(makeup.breakdown[0]).toEqual({ state: "NJ", count: 2 });
    expect(makeup.breakdown[1]).toEqual({ state: "NY", count: 6 });
  });

  it("ignores rows with missing state", () => {
    const rows: LeaderboardRow[] = [
      { id: "a", name: "A", state: "NJ", miles: 5 },
      { id: "b", name: "B", miles: 6 }, // no state
      { id: "c", name: "C", state: "", miles: 7 }, // empty state
    ];
    const makeup = computeCohortMakeup(rows);
    expect(makeup.breakdown).toEqual([{ state: "NJ", count: 1 }]);
    expect(makeup.maxMiles).toBe(7);
  });

  it("returns empty breakdown when given an empty leaderboard", () => {
    const makeup = computeCohortMakeup([]);
    expect(makeup.breakdown).toEqual([]);
    expect(makeup.isMixed).toBe(false);
    expect(makeup.maxMiles).toBe(0);
  });
});

describe("formatCohortMakeup", () => {
  it("formats a same-state cohort without a plus sign", () => {
    const rows: LeaderboardRow[] = Array.from({ length: 10 }, (_, i) => ({
      id: `r${i}`,
      name: `Store ${i}`,
      state: "NJ",
      miles: 5 + i * 0.7,
    }));
    const makeup = computeCohortMakeup(rows);
    const text = formatCohortMakeup(makeup);
    // Max miles ~11.3 - rounded to nearest mile in the callout copy.
    expect(text).toMatch(/^Cohort: 10 NJ stores within \d+ mi\.$/);
    expect(text).not.toContain("+");
  });

  it("formats a cross-state cohort with a plus separator", () => {
    const rows: LeaderboardRow[] = [
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `nj${i}`,
        name: `NJ ${i}`,
        state: "NJ",
        miles: 1 + i,
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `ny${i}`,
        name: `NY ${i}`,
        state: "NY",
        miles: 6 + i,
      })),
    ];
    const makeup = computeCohortMakeup(rows);
    const text = formatCohortMakeup(makeup);
    expect(text).toMatch(/Cohort: 5 NJ \+ 5 NY stores within \d+ mi\./);
  });

  it("formats a three-state cohort joined by plus signs", () => {
    const rows: LeaderboardRow[] = [
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `ca${i}`,
        name: `CA ${i}`,
        state: "CA",
        miles: 5 + i,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        id: `nv${i}`,
        name: `NV ${i}`,
        state: "NV",
        miles: 10 + i,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        id: `or${i}`,
        name: `OR ${i}`,
        state: "OR",
        miles: 30 + i * 10,
      })),
    ];
    const makeup = computeCohortMakeup(rows);
    const text = formatCohortMakeup(makeup);
    // CA leads (count 4), then the two tied 3-state segments separated by +.
    expect(text).toMatch(/^Cohort: 4 CA \+ 3 [A-Z]{2} \+ 3 [A-Z]{2} stores within \d+ mi\.$/);
  });

  it("uses no em-dashes or en-dashes", () => {
    const rows: LeaderboardRow[] = [
      { id: "a", name: "A", state: "NJ", miles: 5 },
      { id: "b", name: "B", state: "NY", miles: 6 },
    ];
    const text = formatCohortMakeup(computeCohortMakeup(rows));
    expect(text).not.toMatch(/[—–]/);
  });

  it("returns null for an empty leaderboard so the callout is suppressed", () => {
    const makeup = computeCohortMakeup([]);
    expect(formatCohortMakeup(makeup)).toBeNull();
  });
});

describe("LeaderboardTable city + state cell", () => {
  it("renders 'City, ST' when a row has both city and state", () => {
    const rows: LeaderboardRow[] = [
      {
        id: "a",
        name: "Example Co-op",
        city: "Springfield",
        state: "NJ",
        miles: 4,
        overall_score: 60,
      },
    ];
    render(<LeaderboardTable rows={rows} />);
    expect(screen.getByText("Springfield, NJ")).toBeInTheDocument();
  });

  it("falls back to just the city when state is missing or empty", () => {
    const rows: LeaderboardRow[] = [
      {
        id: "a",
        name: "City Only",
        city: "Springfield",
        miles: 1,
      },
      {
        id: "b",
        name: "Empty State",
        city: "Newark",
        state: "",
        miles: 2,
      },
    ];
    render(<LeaderboardTable rows={rows} />);
    expect(screen.getByText("Springfield")).toBeInTheDocument();
    expect(screen.getByText("Newark")).toBeInTheDocument();
    // No trailing comma or stray comma slipped in.
    expect(screen.queryByText("Springfield,")).not.toBeInTheDocument();
    expect(screen.queryByText("Newark,")).not.toBeInTheDocument();
  });

  it("omits the city line entirely when city is missing", () => {
    const rows: LeaderboardRow[] = [
      { id: "a", name: "Floating", state: "NJ", miles: 1 },
    ];
    const { container } = render(<LeaderboardTable rows={rows} />);
    expect(container).not.toHaveTextContent("NJ");
  });
});
