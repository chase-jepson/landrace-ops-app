# Design System — Landrace Ops

## Themes

Four first-class themes. Every new surface must render correctly in all four. `mint-dark` is the hard default on first paint.

| Theme | Background | Accent | Type |
|-------|-----------|--------|------|
| `mint-dark` | `#0d0f17` | `#4dffbb` | Dark |
| `orange-dark` | `#0d0f17` | `#ff7a1a` | Dark |
| `forest-light` | `#fafaf7` | `#1f5d3a` | Light |
| `navy-light` | `#f7f8fb` | `#1e3a8a` | Light |

### How themes are applied

1. Browser stores selection in `canna_theme` cookie (non-httpOnly, browser-writable, allowlisted to 4 values)
2. `web-next/middleware.ts` validates the cookie, falls back to `mint-dark`, writes `x-canna-theme` request header
3. `web-next/app/layout.tsx` reads `x-canna-theme` from RSC `headers()`, sets `data-theme="<theme>"` on `<html>`
4. `web-next/app/globals.css` defines all CSS custom properties scoped to `[data-theme="<theme>"]` selectors
5. Components use CSS vars (`var(--color-accent)`, etc.) — never hardcoded hex values

### Theme TS constants

`web-next/lib/tokens.ts` exports:
- `THEMES` — `readonly` tuple of all 4 theme identifiers
- `DEFAULT_THEME` — `"mint-dark"`
- `THEME_SWATCHES` — hex preview dots for the theme-toggle picker UI

## CSS custom properties

All defined in `web-next/app/globals.css`. Key tokens:

### Color tokens

| Token | Purpose |
|-------|---------|
| `--color-bg` | Page background |
| `--color-surface` | Card / panel background |
| `--color-accent` | Primary accent (mint / orange / forest / navy) |
| `--color-text` | Primary text |
| `--color-text-muted` | Secondary / helper text |
| `--color-border` | Standard border color |
| `--border-subtle` | Decorative-only borders (table row separators, prose `<hr>`). Use `border-border-subtle` Tailwind class. |

`--border-subtle` is defined across all four themes as of 2026-05-02.

### Z-index scale

| Token | Value | Use |
|-------|-------|-----|
| `--z-sticky` | 10 | Sticky table headers |
| `--z-fixed` | 450 | Fixed-position elements |
| `--z-dropdown` | 500 | Popovers, dropdowns. Must sit above Leaflet map panes (z=400). |
| `--z-modal-backdrop` | 600 | Modal overlay |
| `--z-modal` | 700 | Modal content |
| `--z-dropdown-in-modal` | 750 | Popovers inside modals (slots between modal and toast) |
| `--z-toast` | 800 | Toast notifications |
| `--z-tooltip` | 900 | Tooltips |

Use `z-[var(--z-dropdown)]` in Tailwind classes rather than raw numbers. Never exceed `--z-tooltip` (900) without updating this table.

### Typography

- Heading/body font: `Outfit` (`--font-outfit`)
- Monospace font: `JetBrains Mono` (`--font-jetbrains-mono`)

Both loaded from `web-next/app/fonts/` with `next/font/local` in `web-next/app/layout.tsx` with CSS variable injection.

## Design-system primitives (`web-next/components/ui/`)

Always check this directory before writing a new component. Reuse before rolling your own.

| Component | Purpose | Notes |
|-----------|---------|-------|
| `app-shell` | Collapsible sidebar (64px collapsed, 240px expanded on hover, overlay mode) + topbar + main content. Theme-aware. | Active nav item gets left-edge mint accent bar. |
| `page-title` | Reads current pathname, returns label via `labelForPath()` from `sidebar-nav.tsx`. | Add new routes to `NAV_ITEMS` in `sidebar-nav.tsx` to get titles automatically. |
| `filter-pill` | Pill-shape filter dropdown with optional count badge. Popover uses `z-[var(--z-dropdown)]`. | |
| `multi-select-pill` | Multi-value variant of `filter-pill`. | |
| `async-multi-select-pill` | Typeahead variant — fetches options asynchronously. | |
| `pager` | `«  ‹  page-range  ›  »` with first/last + boundary-disabling. Supports `hrefFor` for link-based (SSR) pagination. | |
| `combobox` | Generic combobox built on `cmdk`. | `strain-combobox` extends this for strain-typed lookups. |
| `data-grid` | Table primitive used on admin pages. | |
| `button` | Standard button with variant + size props. | |
| `badge` | Status / label badge. | |
| `pill` | Inline label pill. | |
| `input` | Form input. | |
| `field` | Form field wrapper (label + input + error). | |
| `card` | Surface card. | |
| `link` | Styled anchor. | |
| `modal` | Dialog overlay (Radix Dialog under the hood). | |
| `drawer` | Side-panel drawer. | |
| `popover` | Floating popover (Radix Popover). | |
| `tabs` | Tab navigation (Radix Tabs). | |
| `tooltip` | Hover tooltip (Radix Tooltip). | |
| `toast` | Notification toast (Sonner). | |
| `theme-toggle` | Theme picker with swatch preview dots. | |
| `chart` | Chart wrapper (Recharts). | |

## Em-dash rule

**Zero em-dashes or en-dashes** in user-facing copy, Supabase content, or any string that renders to the browser. Use a hyphen (`-`) or rewrite the sentence.

Do not use: `—` (em-dash U+2014), `–` (en-dash U+2013)  
Use instead: `-` (hyphen-minus U+002D) or restructure the sentence

## Tailwind version

Tailwind v4 with `@tailwindcss/postcss`. Configuration via CSS `@theme` blocks in `globals.css`, not `tailwind.config.js`.
