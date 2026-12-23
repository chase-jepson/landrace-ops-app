-- Issue #349: gate Landrace Trivia behind a feature flag, hidden from non-admins
-- until the feature is launch-ready. Mirrors the market_scan_enabled /
-- curated_catalog_enabled / pricing_enabled pattern
-- (20260425100004_feature_flags_seed.sql, 20260522120000_pricing_enabled_flag.sql).
--
-- Ships false: /trivia exists but is hidden from the sidebar + 404'd for
-- non-admins (except /trivia/play/[code], which stays reachable so invited
-- players can join a host's test game) until an admin flips it at
-- /admin/feature-flags.

begin;

insert into public.feature_flags (key, value, description, tags)
values
  ('trivia_enabled', 'false'::jsonb, 'Show Landrace Trivia in nav + allow non-admins to reach /trivia. False until the feature is launch-ready.', array['trivia'])
on conflict (key) do nothing;

-- The middleware route gate reads this flag on the anon/authenticated RLS path
-- (createServerClient), so it must be anon-readable or the read silently
-- returns false. Same classification as the other route-gate flags in
-- 20260522140000_feature_flags_is_public.sql.
update public.feature_flags
  set is_public = true
  where key = 'trivia_enabled';

commit;
