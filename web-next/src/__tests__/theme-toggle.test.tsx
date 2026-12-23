import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ThemeProvider } from "../../lib/theme";
import { ThemeToggle } from "../../components/ui/theme-toggle";

describe("ThemeToggle primitive", () => {
  it("renders trigger button with current theme label", () => {
    render(
      <ThemeProvider initialTheme="mint-dark">
        <ThemeToggle />
      </ThemeProvider>
    );
    const trigger = screen.getByRole("button", { name: /Change theme/ });
    expect(trigger).toBeDefined();
    expect(trigger.getAttribute("aria-label")).toContain("mint-dark");
  });

  it("clicking trigger opens popover with 4 theme options", async () => {
    render(
      <ThemeProvider initialTheme="mint-dark">
        <ThemeToggle />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Change theme/ }));
    await waitFor(() => {
      const options = screen.getAllByRole("option");
      expect(options).toHaveLength(4);
    });
  });

  it("selecting a non-current theme calls setTheme (writes canna_theme cookie)", async () => {
    const cookieSets: string[] = [];
    const original = Object.getOwnPropertyDescriptor(document, "cookie");
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => "",
      set: (v: string) => { cookieSets.push(v); }
    });
    try {
      render(
        <ThemeProvider initialTheme="mint-dark">
          <ThemeToggle />
        </ThemeProvider>
      );
      fireEvent.click(screen.getByRole("button", { name: /Change theme/ }));
      await waitFor(() => screen.getByRole("option", { name: /Orange/ }));
      fireEvent.click(screen.getByRole("option", { name: /Orange/ }));
      expect(cookieSets.some((c) => c.startsWith("canna_theme=orange-dark"))).toBe(true);
    } finally {
      if (original) Object.defineProperty(document, "cookie", original);
    }
  });

  it("current theme option has aria-selected=true", async () => {
    render(
      <ThemeProvider initialTheme="forest-light">
        <ThemeToggle />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Change theme/ }));
    await waitFor(() => {
      const current = screen.getByRole("option", { name: /Forest/ });
      expect(current.getAttribute("aria-selected")).toBe("true");
    });
  });

  it("source uses no hardcoded z-index (inherits from Popover tokens)", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../../components/ui/theme-toggle.tsx"),
      "utf8"
    );
    const literalZ = src.match(/\bz-\d{1,4}\b/g);
    expect(literalZ, `theme-toggle.tsx has hardcoded z-index: ${literalZ?.join(", ")}`).toBeNull();
  });
});
