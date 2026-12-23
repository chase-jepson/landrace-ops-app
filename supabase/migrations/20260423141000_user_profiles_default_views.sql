-- Phase 29 Plan 29-13: add default-view preferences to user_profiles.
--
-- Users can now pick their default view on /curated-catalog and
-- /market-scan from the profile page. When signed in, these are the
-- source of truth; the cookie-based catalog_view / market_scan_view
-- still seeds the initial render for anonymous users.

alter table public.user_profiles
  add column if not exists catalog_default_view text not null default 'table'
    check (catalog_default_view in ('table', 'card'));

alter table public.user_profiles
  add column if not exists market_scan_default_view text not null default 'table'
    check (market_scan_default_view in ('table', 'map'));
