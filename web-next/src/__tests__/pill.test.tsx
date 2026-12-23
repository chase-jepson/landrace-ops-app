import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Pill } from "../../components/ui/pill";

describe("Pill primitive", () => {
  it("renders default (inactive) state as a button", () => {
    render(<Pill>All</Pill>);
    const pill = screen.getByRole("button", { name: "All" });
    expect(pill.tagName).toBe("BUTTON");
    expect(pill.className).toContain("bg-bg-elevated");
    expect(pill.className).toContain("text-text-secondary");
  });

  it("active state applies mint-soft + text-mint", () => {
    render(<Pill active>On</Pill>);
    const pill = screen.getByRole("button");
    expect(pill.className).toContain("bg-mint-soft");
    expect(pill.className).toContain("text-mint");
  });

  it("renders trailing badge-like child content", () => {
    render(
      <Pill>
        Filters <span data-testid="count">3</span>
      </Pill>
    );
    expect(screen.getByTestId("count").textContent).toBe("3");
  });

  it("asChild renders child element with pill classes", () => {
    render(
      <Pill asChild>
        <a href="/x" data-testid="alink">Go</a>
      </Pill>
    );
    const a = screen.getByTestId("alink");
    expect(a.tagName).toBe("A");
    expect(a.className).toContain("rounded-[var(--radius-pill)]");
  });

  it("forwards onClick handler", () => {
    const onClick = vi.fn();
    render(<Pill onClick={onClick}>Click</Pill>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
