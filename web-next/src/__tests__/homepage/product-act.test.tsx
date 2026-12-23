import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProductAct, type ActStat } from "@/components/homepage/product-act";

const stats: ActStat[] = [
  { value: "12", label: "COURSES", description: "Expert-level cannabis retail education." },
  { value: "284", label: "LESSONS", description: "Key takeaways and workbooks." },
  { value: "126", label: "HOURS", description: "In-depth training videos." },
];

describe("ProductAct", () => {
  it("renders all stats (values, labels, descriptions) for accessibility + reduced-motion + SEO", () => {
    render(
      <ProductAct eyebrow="OPERATIONS ACADEMY" stats={stats} imageAlt="Academy lesson player" imageSrc="/x.png" />
    );
    expect(screen.getByText("OPERATIONS ACADEMY")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("COURSES")).toBeInTheDocument();
    expect(screen.getByText(/Expert-level cannabis retail/)).toBeInTheDocument();
    expect(screen.getByText("126")).toBeInTheDocument();
  });
});
