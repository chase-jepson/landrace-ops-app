// Phase 3.6 a11y P3.7: contrast assertion for the new --border-strong token.
//
// Reads the theme blocks out of web-next/app/globals.css, parses the
// --border-strong (rgba) value plus the --bg-base solid value for each
// theme, alpha-composites the border over the background, and verifies the
// resulting contrast ratio meets WCAG AA non-text minimum (3:1).
//
// Why parse the file rather than re-import the canonical fixture:
// the fixture in src/__tests__/fixtures/canonical-theme-tokens.ts is the
// snapshot from the legacy styleguide HTML, which does NOT carry the new
// --border-strong values added in Phase 3.6. Parsing globals.css keeps
// this test honest as the source of truth for the live token values.

import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const GLOBALS_CSS = path.resolve(__dirname, "../../app/globals.css");

type Rgb = { r: number; g: number; b: number };
type Rgba = Rgb & { a: number };

const THEMES = [
  "mint-dark",
  "orange-dark",
  "forest-light",
  "navy-light"
] as const;

type ThemeName = (typeof THEMES)[number];

function readGlobalsCss(): string {
  return fs.readFileSync(GLOBALS_CSS, "utf-8");
}

/** Extract a `:root[data-theme="<name>"]` block (or `:root, :root[data-theme="mint-dark"]`
 *  for the default). Returns the body text inside the curly braces. */
function extractThemeBlock(css: string, theme: ThemeName): string {
  // The default block uses `:root,\n:root[data-theme="mint-dark"]` so we
  // match either selector form for that one. Other themes have their own
  // dedicated `:root[data-theme="<theme>"]` block.
  const selectorPatterns: Record<ThemeName, RegExp> = {
    "mint-dark": /:root\s*,\s*:root\[data-theme="mint-dark"\]\s*\{([\s\S]*?)\}/,
    "orange-dark": /:root\[data-theme="orange-dark"\]\s*\{([\s\S]*?)\}/,
    "forest-light": /:root\[data-theme="forest-light"\]\s*\{([\s\S]*?)\}/,
    "navy-light": /:root\[data-theme="navy-light"\]\s*\{([\s\S]*?)\}/
  };
  const pattern = selectorPatterns[theme];
  const match = css.match(pattern);
  if (!match) throw new Error(`Could not find theme block for ${theme}`);
  return match[1];
}

/** Read a single CSS variable value out of a theme block body. */
function readVar(blockBody: string, name: string): string {
  // Match `--name: <value>;` allowing arbitrary whitespace.
  const re = new RegExp(`--${name}\\s*:\\s*([^;]+);`);
  const m = blockBody.match(re);
  if (!m) throw new Error(`Could not find --${name} in theme block`);
  return m[1].trim();
}

function parseHex(value: string): Rgb {
  const hex = value.replace("#", "");
  const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return { r, g, b };
}

function parseRgba(value: string): Rgba {
  // rgba(255, 255, 255, 0.24)  or  rgb(255, 255, 255)
  const m = value.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`Not an rgb/rgba value: ${value}`);
  const parts = m[1].split(",").map((s) => parseFloat(s.trim()));
  const [r, g, b, a = 1] = parts;
  return { r, g, b, a };
}

function parseColor(value: string): Rgba {
  if (value.startsWith("#")) {
    const { r, g, b } = parseHex(value);
    return { r, g, b, a: 1 };
  }
  return parseRgba(value);
}

/** Alpha-composite `fg` over solid `bg`. Returns an opaque color. */
function compose(fg: Rgba, bg: Rgb): Rgb {
  const r = Math.round(fg.r * fg.a + bg.r * (1 - fg.a));
  const g = Math.round(fg.g * fg.a + bg.g * (1 - fg.a));
  const b = Math.round(fg.b * fg.a + bg.b * (1 - fg.a));
  return { r, g, b };
}

/** Relative luminance per WCAG 2.x formula. */
function relativeLuminance({ r, g, b }: Rgb): number {
  const channel = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

describe("a11y: --border-strong contrast vs --bg-base across themes", () => {
  const css = readGlobalsCss();

  for (const theme of THEMES) {
    it(`${theme}: composed border-strong meets WCAG 1.4.11 (3:1) on bg-base`, () => {
      const block = extractThemeBlock(css, theme);
      const borderStrong = parseColor(readVar(block, "border-strong"));
      const bgBase = parseColor(readVar(block, "bg-base"));
      // bg-base in every theme is a solid hex, but parseColor still returns
      // an alpha; assert it's opaque to catch any future change to a
      // translucent background base (which would invalidate the composite).
      expect(bgBase.a).toBe(1);

      const composed = compose(borderStrong, { r: bgBase.r, g: bgBase.g, b: bgBase.b });
      const ratio = contrastRatio(composed, { r: bgBase.r, g: bgBase.g, b: bgBase.b });

      // Useful breadcrumb on failure: print the measured ratio.
      const formatted = `${theme} border-strong vs bg-base = ${ratio.toFixed(2)}:1`;
      expect(ratio, formatted).toBeGreaterThanOrEqual(3);
    });
  }
});
