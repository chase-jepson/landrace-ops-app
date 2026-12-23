-- Phase 33 (Plan 33-03) — Admin audit log (D-06).
-- Every /api/admin/* mutation writes here through the audit middleware.
-- No UPDATE / DELETE policy is intentional: audit rows are append-only by RLS.
BEGIN;

CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at      timestamptz NOT NULL DEFAULT now(),
  actor_user_id    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  route            text NOT NULL,
  verb             text NOT NULL CHECK (verb IN ('POST','PATCH','PUT','DELETE','SYSTEM')),
  request_body     jsonb,
  target_id        text,
  before_snapshot  jsonb,
  after_snapshot   jsonb,
  response_status  int,
  duration_ms      int,
  search_tsv       tsvector GENERATED ALWAYS AS (
    to_tsvector('english',
      coalesce(route,'') || ' ' || coalesce(target_id,'') || ' ' || coalesce(verb,''))
  ) STORED
);
CREATE INDEX IF NOT EXISTS idx_audit_occurred_at ON public.admin_audit_log (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor       ON public.admin_audit_log (actor_user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_route       ON public.admin_audit_log (route, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_search      ON public.admin_audit_log USING GIN (search_tsv);

ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_log FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_admin_select ON public.admin_audit_log;
CREATE POLICY audit_admin_select ON public.admin_audit_log
  FOR SELECT TO authenticated USING (public.is_admin());

-- Writes use admin JWT via public.is_admin() (matches D-11; service_role is reserved for Edge Functions).
DROP POLICY IF EXISTS audit_admin_insert ON public.admin_audit_log;
CREATE POLICY audit_admin_insert ON public.admin_audit_log
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());

COMMIT;
