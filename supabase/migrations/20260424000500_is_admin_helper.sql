-- supabase/migrations/20260424000500_is_admin_helper.sql
-- Phase 33 — public.is_admin() helper for admin RLS.
-- Depends on: Custom Access Token hook stamping user_role (plan 33-02).
-- NOTE: Runs BEFORE the hook is enabled; policies that call it will
-- safely return false until the hook lands.

BEGIN;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE((auth.jwt() ->> 'user_role') = 'admin', false)
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, anon, service_role;

COMMENT ON FUNCTION public.is_admin() IS
  'Returns true if current JWT has user_role=admin (stamped by Custom Access Token hook, migration 038).';

COMMIT;
