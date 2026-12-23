import type { Config } from "tailwindcss";

// Tailwind v4 delegates theme to `@theme inline { ... }` in app/globals.css so utilities
// resolve to `var(--*)` per-theme. Do NOT add `theme.extend.colors` here — it would
// snapshot hex values at build and break per-theme resolution (29-RESEARCH Pitfall 1).
const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}"
  ]
};

export default config;
