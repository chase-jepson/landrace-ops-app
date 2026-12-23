-- Audit rows are written through write_admin_audit(), which sets the actor and
-- the time itself.

DROP POLICY IF EXISTS audit_admin_insert ON public.admin_audit_log;

CREATE OR REPLACE FUNCTION public.write_admin_audit(
  p_route            text,
  p_verb             text,
  p_request_body     jsonb,
  p_target_id        text,
  p_before_snapshot  jsonb,
  p_after_snapshot   jsonb,
  p_response_status  int,
  p_duration_ms      int
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_id uuid;
BEGIN
  -- Caller MUST be authenticated. service_role calls have NULL auth.uid()
  -- and are intentionally rejected here -- service_role writes go through
  -- direct INSERT in Edge Functions where they bypass FORCE RLS via
  -- BYPASSRLS. This RPC is the JWT-authenticated path only.
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'write_admin_audit: no authenticated user'
      USING ERRCODE = '42501';
  END IF;

  -- Re-check admin role. The RLS policy was the previous gate; pulling
  -- the check inside the function preserves the invariant after the
  -- INSERT policy is dropped.
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'write_admin_audit: caller is not admin'
      USING ERRCODE = '42501';
  END IF;

  -- Verb allowlist mirrors the table CHECK so a typo from JS surfaces here
  -- with a useful message instead of the generic CHECK violation.
  IF p_verb NOT IN ('POST','PATCH','PUT','DELETE','SYSTEM','ACTION') THEN
    RAISE EXCEPTION 'write_admin_audit: invalid verb %', p_verb
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.admin_audit_log (
    actor_user_id,
    occurred_at,
    route,
    verb,
    request_body,
    target_id,
    before_snapshot,
    after_snapshot,
    response_status,
    duration_ms
  ) VALUES (
    v_actor,                       -- forced from JWT, not caller-supplied
    now(),                         -- forced server clock, not caller-supplied
    p_route,
    p_verb,
    p_request_body,
    p_target_id,
    p_before_snapshot,
    p_after_snapshot,
    p_response_status,
    p_duration_ms
  ) RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

ALTER TABLE public.admin_audit_log
  DROP CONSTRAINT IF EXISTS admin_audit_log_verb_check;

ALTER TABLE public.admin_audit_log
  ADD CONSTRAINT admin_audit_log_verb_check
  CHECK (verb IN ('POST','PATCH','PUT','DELETE','SYSTEM','ACTION'));

GRANT EXECUTE ON FUNCTION public.write_admin_audit(
  text, text, jsonb, text, jsonb, jsonb, int, int
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.write_admin_audit(
  text, text, jsonb, text, jsonb, jsonb, int, int
) FROM anon, public;
