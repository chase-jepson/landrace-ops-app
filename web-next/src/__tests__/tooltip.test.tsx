import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "../../components/ui/tooltip";

describe("Tooltip primitive", () => {
  it("renders content when open=true (controlled)", () => {
    render(
      <TooltipProvider>
        <Tooltip open>
          <TooltipTrigger>btn</TooltipTrigger>
          <TooltipContent>tip</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
    // Radix Tooltip renders content twice: once visible, once in a visually-hidden
    // span for screen readers (see role=tooltip live region).
    expect(screen.getAllByText("tip").length).toBeGreaterThanOrEqual(1);
  });

  it("TooltipContent uses z-[var(--z-tooltip)] + token utilities", () => {
    render(
      <TooltipProvider>
        <Tooltip open>
          <TooltipTrigger>b</TooltipTrigger>
          <TooltipContent data-testid="tip">hint</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
    const tip = screen.getByTestId("tip");
    expect(tip.className).toContain("z-[var(--z-tooltip)]");
    expect(tip.className).toContain("text-text-primary");
  });

  it("source has default delayDuration=300 (verified by source inspection)", () => {
    const src = readFileSync(path.resolve(__dirname, "../../components/ui/tooltip.tsx"), "utf8");
    expect(src).toContain("delayDuration = 300");
  });

  it("uses z-index token, no hardcoded numbers", () => {
    const src = readFileSync(path.resolve(__dirname, "../../components/ui/tooltip.tsx"), "utf8");
    const literalZ = src.match(/\bz-\d{1,4}\b/g);
    expect(literalZ, `tooltip.tsx has hardcoded z-index: ${literalZ?.join(", ")}`).toBeNull();
  });
});
