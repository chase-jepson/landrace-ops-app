-- Run the access-token hook as its owner, with a fixed search_path, so that it
-- can read the user's role.

BEGIN;

CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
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

COMMIT;
