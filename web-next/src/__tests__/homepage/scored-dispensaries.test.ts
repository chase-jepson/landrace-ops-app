import { describe, it, expect } from "vitest";
import { HOMEPAGE_MAP_BBOX, HOMEPAGE_MAP_VIEW } from "@/lib/homepage/scored-dispensaries";

describe("HOMEPAGE_MAP_VIEW", () => {
  it("centers within the data bbox, pushed south to show water at the bottom", () => {
    const { latMin, lonMin, latMax, lonMax } = HOMEPAGE_MAP_BBOX;
    const [lat, lon] = HOMEPAGE_MAP_VIEW.center;
    // The view is intentionally NOT the bbox midpoint: it sits south of the
    // dot cluster so the Pacific frames the bottom (#356 polish). Still inside
    // the data bbox so the framed area has real dots.
    expect(lat).toBeGreaterThanOrEqual(latMin);
    expect(lat).toBeLessThanOrEqual(latMax);
    expect(lat).toBeLessThan((latMin + latMax) / 2); // south of midpoint
    expect(lon).toBeGreaterThanOrEqual(lonMin);
    expect(lon).toBeLessThanOrEqual(lonMax);
  });

  it("has a fixed (locked) zoom level", () => {
    expect(typeof HOMEPAGE_MAP_VIEW.zoom).toBe("number");
    expect(HOMEPAGE_MAP_VIEW.zoom).toBeGreaterThan(0);
  });

  it("bbox is a valid, non-empty box", () => {
    expect(HOMEPAGE_MAP_BBOX.latMin).toBeLessThan(HOMEPAGE_MAP_BBOX.latMax);
    expect(HOMEPAGE_MAP_BBOX.lonMin).toBeLessThan(HOMEPAGE_MAP_BBOX.lonMax);
  });
});
