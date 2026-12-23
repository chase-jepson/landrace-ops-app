import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Sparkline, Bar, Line } from "../../components/ui/chart";

describe("Chart primitive", () => {
  it("Sparkline renders svg with polyline + fill path when data.length >= 2", () => {
    const { container } = render(<Sparkline data={[1, 2, 3, 4, 5]} />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.querySelector("polyline")).not.toBeNull();
    expect(svg?.querySelector("path")).not.toBeNull();
    const points = svg?.querySelector("polyline")?.getAttribute("points") ?? "";
    expect(points.split(" ").length).toBe(5);
  });

  it("Sparkline returns null when data.length < 2", () => {
    const { container } = render(<Sparkline data={[1]} />);
    expect(container.querySelector("svg")).toBeNull();
  });

  it("Bar renders one <rect> per data point", () => {
    const { container } = render(<Bar data={[1, 2, 3]} />);
    const rects = container.querySelectorAll("rect");
    expect(rects.length).toBe(3);
  });

  it("Line renders polyline only (no fill path)", () => {
    const { container } = render(<Line data={[1, 2, 3, 4]} />);
    const svg = container.querySelector("svg");
    expect(svg?.querySelector("polyline")).not.toBeNull();
    expect(svg?.querySelector("path")).toBeNull();
  });

  it("all charts use currentColor (theme-aware)", () => {
    const { container: c1 } = render(<Sparkline data={[1, 2, 3]} />);
    expect(c1.innerHTML).toContain("currentColor");
    const { container: c2 } = render(<Bar data={[1, 2, 3]} />);
    expect(c2.innerHTML).toContain("currentColor");
    const { container: c3 } = render(<Line data={[1, 2, 3]} />);
    expect(c3.innerHTML).toContain("currentColor");
  });

  it("chart.tsx imports nothing from recharts/visx/d3 (D-07 compliance)", () => {
    const src = readFileSync(path.resolve(__dirname, "../../components/ui/chart.tsx"), "utf8");
    expect(src).not.toContain("recharts");
    expect(src).not.toContain("visx");
    expect(src).not.toContain("d3");
  });

  it("ariaLabel makes chart visible to AT, otherwise aria-hidden", () => {
    const { container: c1 } = render(<Sparkline data={[1, 2, 3]} ariaLabel="sales trend" />);
    expect(c1.querySelector("svg")?.getAttribute("role")).toBe("img");
    expect(c1.querySelector("svg")?.getAttribute("aria-label")).toBe("sales trend");

    const { container: c2 } = render(<Sparkline data={[1, 2, 3]} />);
    expect(c2.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});
