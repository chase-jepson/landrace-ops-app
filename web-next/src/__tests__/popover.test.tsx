import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Popover, PopoverTrigger, PopoverContent } from "../../components/ui/popover";

describe("Popover primitive", () => {
  it("portals content when open=true", () => {
    render(
      <Popover open>
        <PopoverTrigger>T</PopoverTrigger>
        <PopoverContent>Panel</PopoverContent>
      </Popover>
    );
    expect(screen.getByText("Panel")).toBeDefined();
  });

  it("PopoverContent uses token utilities", () => {
    render(
      <Popover open>
        <PopoverTrigger>T</PopoverTrigger>
        <PopoverContent data-testid="panel">content</PopoverContent>
      </Popover>
    );
    const panel = screen.getByTestId("panel");
    expect(panel.className).toContain("bg-bg-elevated");
    expect(panel.className).toContain("border-border");
    expect(panel.className).toContain("shadow-[var(--shadow-card)]");
  });

  it("uses z-index token, no hardcoded numbers", () => {
    const src = readFileSync(path.resolve(__dirname, "../../components/ui/popover.tsx"), "utf8");
    expect(src).toContain("z-[var(--z-dropdown)]");
    const literalZ = src.match(/\bz-\d{1,4}\b/g);
    expect(literalZ, `popover.tsx has hardcoded z-index: ${literalZ?.join(", ")}`).toBeNull();
  });
});
