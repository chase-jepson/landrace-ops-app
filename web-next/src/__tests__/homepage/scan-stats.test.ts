import { describe, it, expect } from "vitest";
import { SCAN_STATS } from "@/lib/homepage/scan-stats";
import { DIMENSION_ORDER } from "@/lib/compare/report";

describe("SCAN_STATS", () => {
  it("dimensions count matches the rubric DIMENSION_ORDER length", () => {
    expect(SCAN_STATS.dimensions).toBe(DIMENSION_ORDER.length);
  });
  it("has the fixed product constants", () => {
    expect(SCAN_STATS.nearestCompetitors).toBe(10);
    expect(SCAN_STATS.actionPlans).toBe(1);
  });
});
