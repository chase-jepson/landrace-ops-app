import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import {
  CANONICAL_THEME_TOKENS,
  type ThemeName
} from "./fixtures/canonical-theme-tokens";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const GLOBALS_CSS = path.join(REPO_ROOT, "web-next/app/globals.css");
const THEME_REFS: { theme: ThemeName }[] = [
  { theme: "mint-dark" },
  { theme: "orange-dark" },
  { theme: "forest-light" },
  { theme: "navy-light" }
];

// Parse a `:root[data-theme="X"] { ... }` block in globals.css and return
// a token map. Regex is non-greedy and anchored at the first `{` after
// the selector. The fixture (see ./fixtures/canonical-theme-tokens.ts)
// already arrives parsed; only globals.css still gets parsed at runtime.
function parseTokens(css: string, selector: RegExp): Record<string, string> {
  const match = css.match(new RegExp(`${selector.source}\\s*{([^}]*)}`, "s"));
  if (!match) return {};
  const body = match[1];
  const tokens: Record<string, string> = {};
  for (const line of body.split("\n")) {
    const m = line.match(/--([a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (m) tokens[m[1]] = m[2].trim();
  }
  return tokens;
}

function selectorFor(theme: string): RegExp {
  // Matches `:root[data-theme="<theme>"]`, escape the square brackets + quotes.
  return new RegExp(`:root\\[data-theme="${theme}"\\]`);
}

describe("token parity: globals.css matches canonical theme-token snapshot", () => {
  const globals = readFileSync(GLOBALS_CSS, "utf8");

  for (const { theme } of THEME_REFS) {
    it(`theme ${theme}: every canonical token is present in globals.css with the same value`, () => {
      const refTokens = CANONICAL_THEME_TOKENS[theme];
      const globalsTokens = parseTokens(globals, selectorFor(theme));

      const coreTokens = [
        "bg-base", "bg-elevated", "text-primary", "text-secondary", "text-muted",
        "mint", "mint-muted", "mint-soft", "mint-dim", "mint-glow",
        "border", "border-active", "destructive", "warning",
        "radius-input", "radius-card", "radius-pill"
      ];
      for (const token of coreTokens) {
        expect(globalsTokens[token], `globals.css [data-theme="${theme}"] missing --${token}`).toBeDefined();
        if (refTokens[token]) {
          expect(globalsTokens[token], `globals.css --${token} mismatch for ${theme}`)
            .toBe(refTokens[token]);
        }
      }
    });
  }

  it("all 4 themes define the same token keys", () => {
    const themes = THEME_REFS.map(({ theme }) => {
      return { theme, keys: Object.keys(parseTokens(globals, selectorFor(theme))).sort() };
    });
    const referenceKeys = themes[0].keys;
    for (const { theme, keys } of themes.slice(1)) {
      expect(keys, `${theme} key set differs from mint-dark`).toEqual(referenceKeys);
    }
  });

  it("classification tokens (indica/sativa/hybrid) present in all 4 themes", () => {
    for (const { theme } of THEME_REFS) {
      const tokens = parseTokens(globals, selectorFor(theme));
      expect(tokens["indica"], `${theme} missing --indica`).toBeDefined();
      expect(tokens["sativa"], `${theme} missing --sativa`).toBeDefined();
      expect(tokens["hybrid"], `${theme} missing --hybrid`).toBeDefined();
    }
  });

  it("@theme inline block defines --color-* bridges for every semantic color token", () => {
    const themeBlock = globals.match(/@theme\s+inline\s*{([^}]*)}/s)?.[1] ?? "";
    const required = [
      "--color-bg-base", "--color-bg-elevated", "--color-mint", "--color-mint-glow",
      "--color-text-primary", "--color-text-secondary", "--color-text-muted",
      "--color-border", "--color-border-active", "--color-destructive", "--color-warning"
    ];
    for (const key of required) {
      expect(themeBlock).toContain(key);
    }
  });

  it("z-index scale defined in @theme inline", () => {
    const themeBlock = globals.match(/@theme\s+inline\s*{([^}]*)}/s)?.[1] ?? "";
    // Plan 29-14 v5: fixed tier also raised above leaflet's z=400 panes so
    // the collapsible sidebar overlay stays on top when it expands over
    // the Market Scan map.
    const levels = [
      "sticky: 10",
      "fixed: 450",
      "dropdown: 500",
      "modal-backdrop: 600",
      "modal: 700",
      "toast: 800",
      "tooltip: 900"
    ];
    for (const level of levels) {
      expect(themeBlock).toContain(`--z-${level}`);
    }
  });
});
