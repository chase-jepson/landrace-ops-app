-- Phase 30 Plan 30-01: add training-profile columns to user_profiles.
--
-- user_profiles was created by Phase 29 Plan 29-07
-- (20260422000000_user_profiles.sql) and extended by 29-13
-- (20260423141000_user_profiles_default_views.sql). This migration adds the
-- three columns the training platform needs to track role + industry status
-- + Core-Cannabis completion.
--
-- Existing columns, RLS policies, and triggers on user_profiles are
-- intentionally untouched — Phase 29 shipped them correct for Phase 30's
-- read/write model.

alter table public.user_profiles
  add column if not exists role_slug text;

alter table public.user_profiles
  add column if not exists not_in_industry boolean not null default false;

alter table public.user_profiles
  add column if not exists core_completed_at timestamptz;

-- Index for dashboard role-path lookups (every authed dashboard render
-- reads user_profiles.role_slug — keep this cheap).
create index if not exists user_profiles_role_slug_idx
  on public.user_profiles (role_slug)
  where role_slug is not null;
