// Theme + swatch tokens exposed as TS consts. Prefer utility classes
// (`z-[var(--z-modal)]`) over magic-number constants — Z_INDEX and
// BREAKPOINTS were retired 2026-05-03 because nothing imported them
// (knip-confirmed). Reintroduce only when a third-party lib needs the
// raw number and CSS vars don't fit.

export const THEMES = ["mint-dark", "orange-dark", "forest-light", "navy-light"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "mint-dark";

// Theme swatches for UI preview (theme-toggle picker). These hex values are
// intentional, they represent what each theme LOOKS like to the user and are
// rendered as visual preview dots, not as styling on the primitive itself.
// D-14 exempt (plan 29-06 claude_discretion): visual indicator data, not styling.
export interface ThemeSwatch {
  bg: string;
  accent: string;
  label: string;
}

export const THEME_SWATCHES: Record<Theme, ThemeSwatch> = {
  "mint-dark":    { bg: "#0d0f17", accent: "#4dffbb", label: "Mint" },
  "orange-dark":  { bg: "#0d0f17", accent: "#ff7a1a", label: "Orange" },
  "forest-light": { bg: "#fafaf7", accent: "#1f5d3a", label: "Forest" },
  "navy-light":   { bg: "#f7f8fb", accent: "#1e3a8a", label: "Navy" }
};
