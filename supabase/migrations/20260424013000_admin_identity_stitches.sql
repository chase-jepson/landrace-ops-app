-- Phase 33 (Plan 33-03) — Anon → user identity stitching (D-14).
-- Backs the /admin/users/[id] pre-signup journey JOIN.
BEGIN;

CREATE TABLE IF NOT EXISTS public.identity_stitches (
  session_id    uuid NOT NULL,
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  first_seen_at timestamptz,
  stitched_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_identity_stitches_user    ON public.identity_stitches (user_id);
CREATE INDEX IF NOT EXISTS idx_identity_stitches_session ON public.identity_stitches (session_id);

-- Supporting indexes on events / page_views for the pre-login JOIN path.
-- Plan 33-02 (telemetry tables) is deferred per phase 33 option (c). We guard
-- the index creation behind table existence so this migration applies today,
-- and the indexes get installed automatically once 33-02 lands.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='events') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_events_session_anon
             ON public.events (session_id) WHERE user_id IS NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='page_views') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_page_views_session_anon
             ON public.page_views (session_id) WHERE user_id IS NULL';
  END IF;
END $$;

ALTER TABLE public.identity_stitches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_stitches FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS identity_stitches_admin ON public.identity_stitches;
CREATE POLICY identity_stitches_admin ON public.identity_stitches
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Users may INSERT their OWN stitch rows (the login server action calls this under their JWT).
DROP POLICY IF EXISTS identity_stitches_own_insert ON public.identity_stitches;
CREATE POLICY identity_stitches_own_insert ON public.identity_stitches
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

COMMIT;
