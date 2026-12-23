-- Look up a user ID by email for the invite flow. Server roles only.

BEGIN;

CREATE OR REPLACE FUNCTION public.get_user_id_by_email(p_email text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  SELECT id INTO v_user_id
  FROM auth.users
  WHERE lower(email) = lower(p_email)
  LIMIT 1;

  RETURN v_user_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_user_id_by_email FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_id_by_email TO service_role;

COMMIT;
