# ADR 0002: Stack baseline (Phase 28 lock)

- Status: Accepted
- Date: 2026-05-02
- Deciders: Chase Jepson

## Context

Phase 28 was the project's transition from a local skill (SKILL.md + SQLite) into a hosted web application at `landraceops.com`. Multiple stacks were considered for the web tier (Vercel + Postgres, Cloudflare Pages + D1, traditional VPS, Railway full-stack). The data tier had to support a large catalog of products, brands, and dispensaries with sub-second cold loads on the curated catalog page, and the imagery tier had to host hundreds of thousands of product images cheaply.

This ADR backfills the decision that was implicitly locked in Phase 28.

## Decision

The application stack is locked to:

- **Web (Next.js 15)** deployed to **Cloudflare Workers** via `@opennextjs/cloudflare`.
- **API (FastAPI)** deployed to **Railway**.
- **Database**: **Supabase Postgres** (with a connection pooler for the API and direct URL for migrations).
- **Image hosting**: **Cloudflare R2** for rehosted product imagery.
- **Payments** (Phase 32 Market Scan paid report onward): **Stripe** (later replaced by Authorize.net).
- **Auth**: **Supabase Auth** (email/password + Google OAuth); profile data lives in `user_profiles`.

The Phase 28-04 cleanup of products without R2-hosted images and brands under the 10-product threshold is a permanent data-tier rule, not a one-time pass.

## Consequences

- New surfaces (Curated Catalog, Operations Academy, Market Scan, `/admin`) inherit this stack — no per-surface infrastructure decisions.
- Backend scoring logic and rubric weights stay server-side (FastAPI on Railway) and are never bundled to the client.
- Switching any one of these (e.g. away from Cloudflare Workers, or to a different image host) requires a superseding ADR and a planning phase, not an in-flight refactor.
