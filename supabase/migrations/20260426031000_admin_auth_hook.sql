-- supabase/migrations/20260426031000_admin_auth_hook.sql
-- Phase 33 (33-02 Task 2) - Custom Access Token hook: stamps user_role claim onto JWT.
-- Depends on: 20260426030000_user_profiles_role.sql (role column exists).
-- MANUAL FOLLOW-UP: enable hook in Studio > Authentication > Hooks after apply.

BEGIN;

CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  claims jsonb;
  u_role text;
BEGIN
  SELECT role INTO u_role
  FROM public.user_profiles
  WHERE user_id = (event ->> 'user_id')::uuid;

  claims := event -> 'claims';

  IF u_role IS NOT NULL THEN
    claims := jsonb_set(claims, '{user_role}', to_jsonb(u_role));
  ELSE
    claims := jsonb_set(claims, '{user_role}', '"user"');
  END IF;

  RETURN jsonb_set(event, '{claims}', claims);
END;
$$;

GRANT EXECUTE ON FUNCTION public.custom_access_token_hook TO supabase_auth_admin;
REVOKE EXECUTE ON FUNCTION public.custom_access_token_hook FROM authenticated, anon, public;
GRANT ALL ON TABLE public.user_profiles TO supabase_auth_admin;

COMMIT;
