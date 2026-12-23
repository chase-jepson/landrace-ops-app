import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { Button } from "../../components/ui/button";

describe("Button primitive", () => {
  it("renders default ghost/md variant", () => {
    render(<Button>Go</Button>);
    const btn = screen.getByRole("button", { name: "Go" });
    expect(btn.className).toContain("bg-bg-elevated");
    expect(btn.className).toContain("h-9");
  });

  it("primary + lg applies token utilities + sizing", () => {
    render(<Button variant="primary" size="lg">Primary</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("text-mint");
    expect(btn.className).toContain("border-mint-glow");
    expect(btn.className).toContain("h-11");
  });

  it("destructive variant applies destructive token", () => {
    render(<Button variant="destructive">Delete</Button>);
    expect(screen.getByRole("button").className).toContain("text-destructive");
  });

  it("page variant + data-active renders active state", () => {
    render(<Button variant="page" data-active="true">3</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("data-[active=true]:bg-mint");
    expect(btn.getAttribute("data-active")).toBe("true");
  });

  it("asChild renders a non-button element with merged classes (Slot pattern)", () => {
    render(
      <Button asChild variant="primary">
        <a href="/x">Link</a>
      </Button>
    );
    const link = screen.getByRole("link", { name: "Link" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/x");
    expect(link.className).toContain("text-mint");
  });

  it("disabled state applies disabled utilities", () => {
    render(<Button disabled>Off</Button>);
    const btn = screen.getByRole("button") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.className).toContain("disabled:opacity-50");
  });

  it("forwardRef exposes underlying button", () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>Ref</Button>);
    expect(ref.current?.tagName).toBe("BUTTON");
  });
});
