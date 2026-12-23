# Architecture

Landrace Ops is a web platform for cannabis dispensary operators. It has a searchable product catalog, a training academy for staff, a competitive menu analysis tool, a team trivia game, and an admin dashboard. See [ADR 0002](adr/0002-stack-baseline.md) for the stack.

## System topology

```
┌─────────────────────────────────────────────────────────────┐
│  Browser                                                    │
│  curated-catalog · market-scan · operations-academy · admin │
└────────┬────────────────────────────────────────┬───────────┘
         │ Next.js 15 (App Router, RSC)            │
         │ web-next/ — Cloudflare Workers          │
         │ via @opennextjs/cloudflare               │
         │                                          │
         ▼                                          ▼
┌──────────────────────────┐          ┌──────────────────────┐
│  FastAPI  api/main.py    │◄─webhook─│  Authorize.net       │
│  Railway                 │          │                      │
│  19 routers              │          └──────────────────────┘
│  8 service domains       │
│  Procrastinate worker    │◄── POST /api/internal/*  ──── external scheduler
└────────┬─────────────────┘
         │ asyncpg pool (max=10, statement_cache=0)
         │ transaction-mode pooler :6543
         ▼
┌──────────────────────────────────────────────────────────────┐
│  Supabase Postgres + RLS   supabase/migrations/             │
│  Cloudflare R2             product images, videos             │
└──────────────────────────────────────────────────────────────┘
```

## Product surfaces

### Curated Catalog (`/curated-catalog`)

Searchable catalog of cannabis products with brand, strain, category, and attribute filtering. Default sort uses denormalized `sort_*_lower` columns with a composite btree for sub-second cold loads (Option D — [ADR 0004](adr/0004-option-d-denormalized-sort.md)).

- Code: `web-next/app/curated-catalog/`, `web-next/components/Catalog*.tsx`, `web-next/components/Product*.tsx`
- API: `api/routers/products.py`, `api/routers/brands.py`, `api/routers/strains.py`, `api/routers/taxonomy.py`
- Data: `products`, `brands`, `strains`, `categories`, `*_joins` tables
- Feature-flag gated: middleware checks `curated_catalog_enabled` flag; admins always pass through

### Operations Academy (`/operations-academy`)

Reference library and authenticated training platform for dispensary staff. Courses have lessons, section videos, quizzes, and a section-quiz gate. Org admins can require training and track team progress. Course completion generates a shareable certificate.

The browser never gets the quiz answer key. `record_quiz_attempt()` grades a complete attempt and returns which answers were right. Only a passed attempt also returns the correct answers and explanations. A certificate needs every lesson read and every section quiz passed at 80%. Lesson media comes from a private bucket through links that expire.

- Code: `web-next/app/operations-academy/`, `web-next/components/operations-academy/`
- API: `api/routers/academy_checkout.py`, `api/routers/cert_png.py`, `api/routers/reference_guides.py`, `api/routers/packets.py`
- Data: `courses`, `lessons`, `quiz_questions`, `user_course_access`, `user_path_completion`, `lesson_section_completions`, `organizations`
- Auth: lessons gated at RSC level via `requireCourseAccess()`; org-admin `/manage/**` gated via `requireUser()`

### Market Scan (`/market-scan`)

Dispensary directory and competitive analysis report. Runs are free and rate-limited. The paid path (checkout, refund) is still in the code through Authorize.net. Menus are CSV files in the folder that `LOCAL_MENU_DIR` names. Menu reading and scoring run in a Procrastinate background worker.

- Code: `web-next/app/market-scan/`, `web-next/components/compare/` (wizard, report views, score gauges)
- API: `api/routers/compare.py`, `api/routers/payments.py`, `api/services/menu_ingest/`, `api/services/pipeline/`
- Data: `comparison_runs`, `comparison_run_competitors`, `dispensaries`, `csv_parses`
- Feature-flag gated: `market_scan_enabled` flag; same middleware gate as Curated Catalog
- Pricing source of truth: `api/routers/pricing.py` — web and API read the same cents amount (no drift)

## Data flow

### Anonymous catalog search

```
Browser → Next RSC page (web-next/app/curated-catalog/page.tsx)
       → fetch GET /api/products?... (NEXT_PUBLIC_API_BASE_URL)
       → api/routers/products.py (Pydantic validates query params)
       → asyncpg pool (api/db.py)
       → Postgres: ORDER BY sort_brand_lower, sort_name_lower, id
         using composite btree on denormalized columns (Option D)
       → Pydantic serialize to FLAT product shape (api/schemas/public_api.py)
       → Next streams RSC HTML to browser
```

### Market Scan run

```
Browser → CompareWizardModal (web-next/components/compare/)
       → POST /api/compare/ingest/dispensary reads the home menu
       → POST /api/compare/runs creates the run and queues the job
       → Procrastinate worker (queue=comparisons, concurrency=1)
         → api/services/pipeline/executor.py
         → api/services/selection/ picks nearby stores
         → api/services/menu_ingest/ reads their CSV files
         → api/services/scoring/ (8 dimensions)
       → results persisted to comparison_runs
       → GET /api/compare/runs/{id}/report served to browser
```

A store's `menu_url` is `local://<file>.csv`. The import matches the CSV columns to menu fields by their words (`column_detect.py`) and each row's category to a scoring category (`categories.py`). The README lists the columns.

### Authenticated org-admin action

```
Browser → Next RSC layout (requireUser() in web-next/lib/auth/require-user.ts)
       → Supabase Auth validates session cookie via @supabase/ssr
       → RLS policies on user_profiles, organizations enforce row access
       → API calls carry Authorization: Bearer <JWT>
       → api/auth.py decodes JWT, checks user_profiles.role
       → Handler runs under asyncpg schema-owner pool (bypasses RLS)
         unless table uses FORCE RLS (see ADR 0005)
```

### Payment webhook

```
POST /api/payments/authorize-net/webhook
  → CSRF origin guard EXEMPT (no browser Origin header)
  → signature check in api/services/payments/authorize_net.py
  → api/services/payments/handlers.py records the event once and updates the payment
```

## Auth

- **Provider:** Supabase Auth (email/password + Google OAuth)
- **Web:** `@supabase/ssr` — session cookie refreshed on every middleware pass (`web-next/middleware.ts`). RSC pages call `requireUser()` or `requireCourseAccess()` for gated routes.
- **API:** Bearer JWT in `Authorization` header. `api/auth.py` decodes via `PyJWT`. `require_admin()` dependency checks `user_profiles.role = 'admin'` via DB fallback if JWT claim is absent.
- **Middleware gates:** only `/market-scan`, `/curated-catalog`, and `/trivia` are gated in `middleware.ts` (feature-flag). All other auth enforcement is at RSC level. Do not add middleware gates for RSC-protected routes.
- **RLS:** all public tables have RLS enabled. A test checks this. The catalog tables have no browser policy, because only the API reads them. Tables with PII or payment data use `FORCE ROW LEVEL SECURITY` where the write path allows it; see [ADR 0005](adr/0005-force-rls-vs-service-role.md) for the decision criteria and deferred tables.

## Theme system

Four first-class themes: `mint-dark` (default), `orange-dark`, `forest-light`, `navy-light`.

1. Browser stores choice in `canna_theme` cookie (non-httpOnly, browser-set)
2. `middleware.ts` validates the cookie against the 4-value allowlist, falls back to `mint-dark`, writes `x-canna-theme` request header
3. `web-next/app/layout.tsx` reads the header from RSC `headers()`, resolves the theme, sets `data-theme` on `<html>`
4. `web-next/app/globals.css` defines CSS custom properties per `[data-theme]` selector
5. `web-next/lib/tokens.ts` exports `THEMES`, `DEFAULT_THEME`, `THEME_SWATCHES` as TS constants

See [design-system.md](design-system.md) for the full token reference and component primitives.

## State boundaries

| Store | What lives there | Notes |
|-------|-----------------|-------|
| Supabase Postgres | Catalog data, users, orgs, payments, courses, events | Source of truth for all live data |
| Cloudflare R2 | Product images; lesson videos | Images: public bucket. Lesson videos: private bucket. Dispensary geojson cached at `dispensaries/geojson/all.json.gz` |
| Browser cookie | Theme preference (`canna_theme` cookie) | Non-sensitive; falls back to `mint-dark` |
| Browser memory | Compare wizard state (`lib/compare/state.tsx`), React Query cache | Ephemeral |
| FastAPI in-process | `_geojson_cache` (dispensary geojson) | Seeded by cron, R2 fallback on miss |

## Background jobs

An external scheduler POSTs to authenticated `/api/internal/*` endpoints. See [docs/operations/cron-triggers.md](operations/cron-triggers.md).

| Job | Trigger | What it does |
|-----|---------|-------------|
| `warm-geojson` | External scheduler | Builds dispensary FeatureCollection, uploads gzipped to R2 |
| Compare run pipeline | New run → worker | Reads and scores competitors, writes results to `comparison_runs` |

Procrastinate runs concurrency=1 on the `comparisons` queue. Disable on web-only Railway dynos with `PROCRASTINATE_WORKER_ENABLED=false`.

## External integrations

| Integration | Used for | Auth | Notes |
|-------------|---------|------|-------|
| Authorize.net | Checkout and refunds | API login + transaction key | `api/services/payments/` |
| Supabase Auth | User auth + JWT issuance | Project URL + anon/service keys | email + Google OAuth |
| Cloudflare R2 | Product images, training videos, geojson cache | S3 API with signed requests | `api/services/r2/client.py` |
| Resend | Transactional email | API key + `RESEND_FROM_EMAIL` | From `api/services/email/` and `web-next/lib/email/` |

## Key invariants

- Backend scoring logic (`api/services/scoring/`) and rubric weights are **never bundled to the client**.
- FLAT product shape: `api/schemas/public_api.py` — all public product endpoints validate against this.
- Route canonical list: `docs/routes.md` — add every new top-level route there on the same PR it ships.
- Pricing source of truth: `api/routers/pricing.py` — never hardcode price cents in the frontend.
