import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Toaster, toast } from "../../components/ui/toast";

const TOAST_SRC = path.resolve(__dirname, "../../components/ui/toast.tsx");

describe("Toast primitive (sonner)", () => {
  it("exports Toaster component + toast function", () => {
    expect(typeof Toaster).toBe("function");
    expect(typeof toast).toBe("function");
  });

  it("source wraps sonner (not @radix-ui/react-toast) per D-09", () => {
    const src = readFileSync(TOAST_SRC, "utf8");
    expect(src).toContain('from "sonner"');
    expect(src).not.toContain("@radix-ui/react-toast");
  });

  it("source uses position=bottom-right + z-[var(--z-toast)]", () => {
    const src = readFileSync(TOAST_SRC, "utf8");
    expect(src).toContain('position="bottom-right"');
    expect(src).toContain("z-[var(--z-toast)]");
  });

  it("source references tokens via var(--*), no raw hex (D-14)", () => {
    const src = readFileSync(TOAST_SRC, "utf8");
    expect(src).toContain("var(--bg-elevated)");
    expect(src).toContain("var(--text-primary)");
    const hexMatches = src.match(/#[0-9a-fA-F]{3,8}\b/g);
    expect(hexMatches, `toast.tsx has raw hex: ${hexMatches?.join(", ")}`).toBeNull();
  });
});
