import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Badge } from "../../components/ui/badge";

describe("Badge primitive", () => {
  it("default variant renders a span with font-mono + text-text-muted", () => {
    render(<Badge>Beta</Badge>);
    const b = screen.getByText("Beta");
    expect(b.tagName).toBe("SPAN");
    expect(b.className).toContain("font-mono");
    expect(b.className).toContain("text-text-muted");
  });

  it("mint variant applies bg-mint-dim + text-mint", () => {
    render(<Badge variant="mint">Live</Badge>);
    const b = screen.getByText("Live");
    expect(b.className).toContain("bg-mint-dim");
    expect(b.className).toContain("text-mint");
  });

  it("destructive variant applies destructive utilities", () => {
    render(<Badge variant="destructive">X</Badge>);
    expect(screen.getByText("X").className).toContain("text-destructive");
  });

  it("warning variant applies warning utilities", () => {
    render(<Badge variant="warning">!</Badge>);
    expect(screen.getByText("!").className).toContain("text-warning");
  });

  it("classification=indica uses --indica token utilities", () => {
    render(<Badge variant="classification" data-classification="indica">Indica</Badge>);
    const b = screen.getByText("Indica");
    expect(b.getAttribute("data-classification")).toBe("indica");
    expect(b.className).toContain("data-[classification=indica]:text-indica");
  });

  it("classification=sativa uses --sativa token utilities", () => {
    render(<Badge variant="classification" data-classification="sativa">Sativa</Badge>);
    const b = screen.getByText("Sativa");
    expect(b.getAttribute("data-classification")).toBe("sativa");
    expect(b.className).toContain("data-[classification=sativa]:text-sativa");
  });

  it("classification=hybrid uses --hybrid token utilities", () => {
    render(<Badge variant="classification" data-classification="hybrid">Hybrid</Badge>);
    const b = screen.getByText("Hybrid");
    expect(b.getAttribute("data-classification")).toBe("hybrid");
    expect(b.className).toContain("data-[classification=hybrid]:text-hybrid");
  });

  it("badge.tsx source file contains NO raw hex values (D-14)", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../../components/ui/badge.tsx"),
      "utf8"
    );
    const hexMatches = src.match(/#[0-9a-fA-F]{3,8}\b/g);
    expect(hexMatches, `badge.tsx contains raw hex values: ${hexMatches?.join(", ")}`).toBeNull();
  });
});
