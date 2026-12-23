-- Public roles can read flag values but not flag descriptions.

REVOKE SELECT (description) ON public.feature_flags FROM anon, authenticated;

COMMENT ON COLUMN public.feature_flags.description IS
  'Admin-only. Roadmap context for the flag. SELECT(description) revoked from anon/authenticated; only service-role + admin endpoints may read it.';
