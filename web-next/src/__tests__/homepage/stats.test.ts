import { describe, it, expect } from "vitest";
import { computeVideoHours, ACADEMY_FALLBACK } from "@/lib/homepage/stats";

describe("computeVideoHours", () => {
  it("rounds total minutes up to whole hours", () => {
    expect(computeVideoHours(7567)).toBe(127); // 7567/60 = 126.1 -> 127
  });
  it("returns 0 for no minutes", () => {
    expect(computeVideoHours(0)).toBe(0);
  });
});

describe("ACADEMY_FALLBACK", () => {
  it("has sane non-zero fallback numbers for graceful degradation", () => {
    expect(ACADEMY_FALLBACK.courses).toBeGreaterThan(0);
    expect(ACADEMY_FALLBACK.lessons).toBeGreaterThan(0);
    expect(ACADEMY_FALLBACK.videoHours).toBeGreaterThan(0);
  });
});
