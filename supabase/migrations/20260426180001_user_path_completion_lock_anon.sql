-- Certificate rows are read through the certificate view, not from the table.

BEGIN;

DROP POLICY IF EXISTS "completion_public_read_by_id" ON public.user_path_completion;

REVOKE SELECT ON public.user_path_completion FROM anon;

GRANT SELECT ON public.certificate_view TO anon, authenticated;

ALTER VIEW public.certificate_view SET (security_invoker = false);

COMMIT;
