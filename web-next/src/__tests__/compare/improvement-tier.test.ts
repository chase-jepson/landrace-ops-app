import { describe, expect, it } from "vitest";
import {
  splitImprovementsByTier,
  type ImprovementEntry,
} from "@/lib/compare/report";

describe("splitImprovementsByTier (#257)", () => {
  it("partitions improvements by tier field", () => {
    const items: ImprovementEntry[] = [
      { title: "Big fix", tier: "action", estimated_impact: 4.0 },
      { title: "Maintain", tier: "hygiene", estimated_impact: 0.5 },
      { title: "Mid", tier: "action", estimated_impact: 1.5 },
    ];
    const { action, hygiene } = splitImprovementsByTier(items);
    expect(action.map((i) => i.title)).toEqual(["Big fix", "Mid"]);
    expect(hygiene.map((i) => i.title)).toEqual(["Maintain"]);
  });

  it("treats legacy entries without tier as action tier", () => {
    const items: ImprovementEntry[] = [
      { title: "Legacy", estimated_impact: 2.0 },
    ];
    const { action, hygiene } = splitImprovementsByTier(items);
    expect(action).toHaveLength(1);
    expect(hygiene).toHaveLength(0);
  });

  it("preserves input order within each tier", () => {
    const items: ImprovementEntry[] = [
      { title: "A", tier: "hygiene" },
      { title: "B", tier: "action" },
      { title: "C", tier: "hygiene" },
      { title: "D", tier: "action" },
    ];
    const { action, hygiene } = splitImprovementsByTier(items);
    expect(action.map((i) => i.title)).toEqual(["B", "D"]);
    expect(hygiene.map((i) => i.title)).toEqual(["A", "C"]);
  });
});
