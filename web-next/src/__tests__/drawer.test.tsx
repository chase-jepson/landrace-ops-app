import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";

function renderOpen(side?: "right" | "left" | "bottom") {
  render(
    <Drawer defaultOpen>
      <DrawerTrigger>open</DrawerTrigger>
      <DrawerContent side={side}>body</DrawerContent>
    </Drawer>
  );
}

describe("Drawer side variants", () => {
  it("defaults to right (preserves ProductDetailDrawer)", () => {
    renderOpen();
    const content = document.querySelector('[role="dialog"]');
    expect(content?.className).toMatch(/right-0/);
    expect(content?.className).toMatch(/border-l/);
    expect(content?.className).toMatch(/slide-in-from-right/);
  });

  it("renders left variant when side=\"left\"", () => {
    renderOpen("left");
    const content = document.querySelector('[role="dialog"]');
    expect(content?.className).toMatch(/left-0/);
    expect(content?.className).toMatch(/border-r/);
    expect(content?.className).toMatch(/max-w-xs/);
    expect(content?.className).toMatch(/slide-in-from-left/);
  });

  it("renders bottom variant when side=\"bottom\"", () => {
    renderOpen("bottom");
    const content = document.querySelector('[role="dialog"]');
    expect(content?.className).toMatch(/bottom-0/);
    expect(content?.className).toMatch(/border-t/);
    expect(content?.className).toMatch(/max-h-\[85vh\]/);
    expect(content?.className).toMatch(/rounded-t-/);
    expect(content?.className).toMatch(/slide-in-from-bottom/);
  });

  it("renders 44x44 hit area on the close button (MOB-14)", () => {
    renderOpen();
    const close = screen.getByRole("button", { name: /close/i });
    expect(close.className).toMatch(/h-11/);
    expect(close.className).toMatch(/w-11/);
    expect(close.className).toMatch(/inline-flex/);
  });

  it("respects user-supplied className via cn()", () => {
    render(
      <Drawer defaultOpen>
        <DrawerTrigger>open</DrawerTrigger>
        <DrawerContent className="custom-extra">body</DrawerContent>
      </Drawer>
    );
    const content = document.querySelector('[role="dialog"]');
    expect(content?.className).toMatch(/custom-extra/);
  });
});
