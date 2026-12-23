-- supabase/migrations/20260424001000_admin_telemetry.sql
-- Phase 33 — Admin dashboard telemetry source tables.
-- Depends on: 20260424000500_is_admin_helper.sql (public.is_admin()).
--             Custom Access Token hook (plan 33-02) for RLS to return admin rows.
-- Tables: events, page_views, errors.

BEGIN;

-- 1. events ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  user_id       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  session_id    uuid NOT NULL,
  surface       text NOT NULL CHECK (surface IN ('web-next','training','compare')),
  event_type    text NOT NULL,
  properties    jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash       text,
  ua_hash       text,
  search_tsv    tsvector GENERATED ALWAYS AS (
    to_tsvector('english',
      coalesce(event_type,'') || ' ' || coalesce(surface,'') || ' ' || coalesce(properties::text,''))
  ) STORED
);
CREATE INDEX IF NOT EXISTS idx_events_occurred_at ON public.events (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_user_id     ON public.events (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_events_session_id  ON public.events (session_id);
CREATE INDEX IF NOT EXISTS idx_events_event_type  ON public.events (event_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_surface     ON public.events (surface, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_search      ON public.events USING GIN (search_tsv);

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events FORCE ROW LEVEL SECURITY;

CREATE POLICY events_admin_all ON public.events
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Anon INSERT only: must have session_id, must not claim a user_id.
CREATE POLICY events_anon_insert ON public.events
  FOR INSERT TO anon
  WITH CHECK (user_id IS NULL AND session_id IS NOT NULL);

-- Authenticated user INSERT: user_id must match auth.uid(), or NULL.
CREATE POLICY events_authed_insert ON public.events
  FOR INSERT TO authenticated
  WITH CHECK (user_id IS NULL OR user_id = (SELECT auth.uid()));

-- 2. page_views -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.page_views (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  user_id         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  session_id      uuid NOT NULL,
  surface         text NOT NULL CHECK (surface IN ('web-next','training','compare')),
  route           text NOT NULL,
  referrer        text,
  utm_source      text,
  utm_medium      text,
  utm_campaign    text,
  utm_term        text,
  utm_content     text
);
CREATE INDEX IF NOT EXISTS idx_page_views_occurred_at ON public.page_views (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_page_views_session_id  ON public.page_views (session_id);
CREATE INDEX IF NOT EXISTS idx_page_views_user_id     ON public.page_views (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_page_views_route       ON public.page_views (route, occurred_at DESC);

ALTER TABLE public.page_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_views FORCE ROW LEVEL SECURITY;

CREATE POLICY page_views_admin_all ON public.page_views
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY page_views_anon_insert ON public.page_views
  FOR INSERT TO anon
  WITH CHECK (user_id IS NULL AND session_id IS NOT NULL);

CREATE POLICY page_views_authed_insert ON public.page_views
  FOR INSERT TO authenticated
  WITH CHECK (user_id IS NULL OR user_id = (SELECT auth.uid()));

-- 3. errors ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.errors (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at      timestamptz NOT NULL DEFAULT now(),
  level            text NOT NULL CHECK (level IN ('debug','info','warn','error','fatal')),
  surface          text NOT NULL CHECK (surface IN ('web-next','training','compare','api','edge','worker')),
  route            text,
  user_id          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  session_id       uuid,
  message          text NOT NULL,
  stack            text,
  component_stack  text,
  request_id       text,
  build_sha        text,
  properties       jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_tsv       tsvector GENERATED ALWAYS AS (
    to_tsvector('english',
      coalesce(message,'') || ' ' || coalesce(route,'') || ' ' || coalesce(level,''))
  ) STORED
);
CREATE INDEX IF NOT EXISTS idx_errors_occurred_at ON public.errors (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_errors_level       ON public.errors (level, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_errors_surface     ON public.errors (surface, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_errors_user_id     ON public.errors (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_errors_search      ON public.errors USING GIN (search_tsv);

ALTER TABLE public.errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.errors FORCE ROW LEVEL SECURITY;

CREATE POLICY errors_admin_all ON public.errors
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY errors_authed_insert ON public.errors
  FOR INSERT TO authenticated
  WITH CHECK (user_id IS NULL OR user_id = (SELECT auth.uid()));

CREATE POLICY errors_anon_insert ON public.errors
  FOR INSERT TO anon
  WITH CHECK (user_id IS NULL);

-- 4. Table-level grants ---------------------------------------------------
-- RLS gates row visibility, but Postgres also requires table-level
-- privileges. Without these, non-admin authenticated users hit
-- "permission denied" before RLS even evaluates — masking the deny-by-default
-- contract that downstream plans (33-02 hook, admin SELECT smoke tests) rely on.
-- Granting SELECT/INSERT/UPDATE/DELETE on all three tables makes RLS the
-- single source of truth for access decisions.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.events     TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.page_views TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.errors     TO authenticated;

-- Anon needs INSERT only (D-01 /api/events ingest path).
GRANT INSERT ON public.events     TO anon;
GRANT INSERT ON public.page_views TO anon;
GRANT INSERT ON public.errors     TO anon;

COMMIT;
