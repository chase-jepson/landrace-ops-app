import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CourseGrid } from "@/components/homepage/course-grid";
import type { HomepageCourseGroup } from "@/lib/homepage/courses";

const GROUPS: HomepageCourseGroup[] = [
  {
    group: "core",
    label: "Start here",
    courses: [{ slug: "core-cannabis", title: "Core Cannabis", description: "The prerequisite.", group: "core", isLive: true }],
  },
  {
    group: "soon",
    label: "Coming soon",
    courses: [{ slug: "elective-ecommerce", title: "eCommerce", description: "Online ordering elective.", group: "soon", isLive: false }],
  },
];

describe("CourseGrid", () => {
  it("renders every course title + its group label (SSR-visible for SEO/accessibility)", () => {
    render(<CourseGrid groups={GROUPS} />);
    expect(screen.getByText("Start here")).toBeInTheDocument();
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Core Cannabis/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /eCommerce/ })).toBeInTheDocument();
  });

  it("badges coming-soon courses as 'Soon'", () => {
    render(<CourseGrid groups={GROUPS} />);
    expect(screen.getByText("Soon")).toBeInTheDocument();
  });

  it("shows the first course's description by default and swaps it on hover", () => {
    render(<CourseGrid groups={GROUPS} />);
    // Default active = first course; its description shows in the detail panel.
    expect(screen.getAllByText("The prerequisite.").length).toBeGreaterThan(0);

    fireEvent.mouseEnter(screen.getByRole("button", { name: /eCommerce/ }));
    expect(screen.getAllByText("Online ordering elective.").length).toBeGreaterThan(0);
  });
});
