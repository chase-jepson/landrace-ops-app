import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Card } from "../../components/ui/card";

describe("Card primitive", () => {
  it("renders default static surface with shadow + padding", () => {
    render(<Card data-testid="card">hi</Card>);
    const card = screen.getByTestId("card");
    expect(card.tagName).toBe("DIV");
    expect(card.className).toContain("bg-bg-elevated");
    expect(card.className).toContain("border-border");
    expect(card.className).toContain("p-7");
    expect(card.className).toContain("shadow-[var(--shadow-card)]");
  });

  it("hover variant adds translate + hover shadow + cursor-pointer", () => {
    render(<Card variant="hover" data-testid="card">hi</Card>);
    const card = screen.getByTestId("card");
    expect(card.className).toContain("hover:-translate-y-0.5");
    expect(card.className).toContain("hover:shadow-[var(--shadow-hover)]");
    expect(card.className).toContain("cursor-pointer");
  });

  it("asChild renders a non-div element with card classes (Slot)", () => {
    render(
      <Card asChild data-testid="art">
        <article>story</article>
      </Card>
    );
    const art = screen.getByTestId("art");
    expect(art.tagName).toBe("ARTICLE");
    expect(art.className).toContain("bg-bg-elevated");
  });

  it("merges custom className via twMerge", () => {
    render(<Card className="mt-4" data-testid="card">hi</Card>);
    const card = screen.getByTestId("card");
    expect(card.className).toContain("mt-4");
    expect(card.className).toContain("bg-bg-elevated");
  });
});
