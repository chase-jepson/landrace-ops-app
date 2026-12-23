import { describe, it, expect } from "vitest";
import { buildCourseGroups, type HomepageCourseRow } from "@/lib/homepage/courses";

function row(partial: Partial<HomepageCourseRow> & Pick<HomepageCourseRow, "slug" | "title" | "type">): HomepageCourseRow {
  return {
    role_slug: null,
    description: "desc",
    is_live: true,
    order: 0,
    ...partial,
  };
}

const ROWS: HomepageCourseRow[] = [
  row({ slug: "core-cannabis", title: "Core Cannabis", type: "core", order: 1 }),
  row({ slug: "role-buyer", title: "Buyer", type: "role", role_slug: "buyer", order: 10 }),
  row({ slug: "role-front-of-house", title: "Front of House", type: "role", role_slug: "front-of-house", order: 10 }),
  row({ slug: "elective-loyalty-programs", title: "Loyalty Programs", type: "standalone", order: 20 }),
  row({ slug: "elective-advanced-retail", title: "Retail Strategy", type: "standalone", order: 20 }),
  row({ slug: "elective-ecommerce", title: "eCommerce", type: "standalone", is_live: false, order: 20 }),
];

describe("buildCourseGroups", () => {
  it("buckets courses into core / track / elective / soon by type + is_live", () => {
    const groups = buildCourseGroups(ROWS);
    const byGroup = Object.fromEntries(groups.map((g) => [g.group, g.courses.map((c) => c.title)]));

    expect(byGroup.core).toEqual(["Core Cannabis"]);
    expect(byGroup.track).toEqual(["Front of House", "Buyer"]); // ROLE_ORDER, not alphabetical
    expect(byGroup.elective).toEqual(["Loyalty Programs", "Retail Strategy"]); // alphabetical
    expect(byGroup.soon).toEqual(["eCommerce"]); // is_live=false -> soon, regardless of type
  });

  it("emits groups in render order and drops empty ones", () => {
    const groups = buildCourseGroups([row({ slug: "core-cannabis", title: "Core Cannabis", type: "core" })]);
    expect(groups.map((g) => g.group)).toEqual(["core"]); // only the non-empty group
  });

  it("flags coming-soon courses as not live", () => {
    const soon = buildCourseGroups(ROWS).find((g) => g.group === "soon");
    expect(soon?.courses.every((c) => c.isLive === false)).toBe(true);
  });

  it("drops reserved __ fixture courses", () => {
    const groups = buildCourseGroups([
      row({ slug: "__e2e__", title: "Fixture", type: "core" }),
      row({ slug: "core-cannabis", title: "Core Cannabis", type: "core" }),
    ]);
    const titles = groups.flatMap((g) => g.courses.map((c) => c.title));
    expect(titles).toEqual(["Core Cannabis"]);
  });
});
