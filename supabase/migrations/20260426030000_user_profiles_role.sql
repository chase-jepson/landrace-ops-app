-- supabase/migrations/20260426030000_user_profiles_role.sql
-- Phase 33 (33-02 Task 1) - Add role column to user_profiles for admin gating (D-11).
-- Distinct from Phase 30's role_slug (training-platform role).

BEGIN;

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user'
    CHECK (role IN ('user','admin'));

CREATE INDEX IF NOT EXISTS idx_user_profiles_role
  ON public.user_profiles (role)
  WHERE role = 'admin';

COMMENT ON COLUMN public.user_profiles.role IS
  'Phase 33 admin gating. Values: user (default), admin. Distinct from role_slug (training).';

COMMIT;
