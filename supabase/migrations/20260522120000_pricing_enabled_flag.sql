-- Issue #348: gate the dedicated /pricing page behind a feature flag, hidden
-- until pricing/tiers are finalized. Mirrors the market_scan_enabled /
-- curated_catalog_enabled pattern (20260425100004_feature_flags_seed.sql).
--
-- Ships false: /pricing exists but is hidden from nav + footer for non-admins
-- until an admin flips it via /admin/feature-flags.

insert into public.feature_flags (key, value, description, tags)
values
  ('pricing_enabled', 'false'::jsonb, 'Show /pricing in nav + footer to non-admins. False until pricing/tiers are finalized.', array['pricing','footer'])
on conflict (key) do nothing;
