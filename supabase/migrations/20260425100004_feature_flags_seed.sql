-- Phase 30.1 - Wave 0 - Seed academy launch flags into the existing feature_flags table.
--
-- Existing schema (DO NOT recreate): key text PK, value jsonb, description text,
-- tags text[], scope text, updated_at timestamptz, updated_by uuid.
-- Source: supabase/migrations/20260424011000_admin_feature_flags.sql.
--
-- These flags ship with value=false during the academy-only launch. Admins flip
-- them via /admin/feature-flags (Wave 1 plan 30.1-03) once Market Scan and the
-- Curated Catalog are ready for public traffic.

insert into public.feature_flags (key, value, description, tags)
values
  ('market_scan_enabled',     'false'::jsonb, 'Show /market-scan to non-admins. False during academy-only launch.', array['phase-30.1','academy-launch']),
  ('curated_catalog_enabled', 'false'::jsonb, 'Show /curated-catalog to non-admins. False during academy-only launch.', array['phase-30.1','academy-launch'])
on conflict (key) do nothing;
