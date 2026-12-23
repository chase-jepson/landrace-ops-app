-- Issue #133: HEAD-probe cache for product image URLs.
--
-- The market-scan pipeline HEAD-probes every unique product image
-- URL and rolls 4xx/5xx + connection-error results into the polish_hygiene
-- scorer. To stop re-probing the same URL on every run, we cache HEAD
-- results in this table for 24h. Re-probes happen when `probed_at` falls
-- outside the TTL window (`probed_at > now() - interval '24 hours'`).
--
-- Security model:
--   * Server-side data only. NEVER user-readable.
--   * RLS enabled + FORCED so even the schema-owner role goes through
--     a written-down policy (ADR-0008 Path B). FastAPI's asyncpg pool
--     authenticates as `postgres`, so we add an explicit `to postgres`
--     carve-out — same pattern as comparison_runs.
--   * No anon / authenticated grants — there is no app-tier reason to
--     read this table.
--
-- Mirrors supabase/migrations/_TEMPLATE_force_rls.sql Path B.

create table if not exists public.image_probe_cache (
  url_hash text primary key,
  status_code int,
  content_type text,
  probed_at timestamptz not null default now()
);

-- TTL sweep index: re-probe queries filter on probed_at > now() - interval.
-- We don't ship a sweep job — stale rows naturally get rewritten when the
-- next probe re-checks the URL.
create index if not exists image_probe_cache_probed_at_idx
  on public.image_probe_cache (probed_at);

alter table public.image_probe_cache enable row level security;

-- Path B: explicit `to postgres` carve-out so the asyncpg pool (which
-- runs as the schema-owner) can read + write through FORCE RLS.
drop policy if exists image_probe_cache_owner_role_all
  on public.image_probe_cache;
create policy image_probe_cache_owner_role_all on public.image_probe_cache
  for all to postgres
  using (true) with check (true);

alter table public.image_probe_cache force row level security;
