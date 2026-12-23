-- supabase/migrations/20260426010000_admin_realtime_triggers.sql
-- Phase 33 plan 05 (D-03) unified admin activity feed via Supabase Realtime.
-- Depends on: 20260424001000_admin_telemetry.sql (events, errors tables),
--             20260424000500_is_admin_helper.sql (public.is_admin()),
--             plan 33-02 Custom Access Token auth hook (user_role JWT claim).
-- Allowlist MUST stay in sync with events/schema.yaml `activity_feed_allowlist`.
--
-- Implementation notes
--   1. PL/pgSQL resolves NEW.<field> against the actual row type at runtime, so a
--      single trigger function referencing both events.event_type and errors.level
--      fails the moment it runs (record has no field "level"). We use two
--      table-specific trigger functions that share a common topic and event name.
--   2. The Supabase docs reference realtime.broadcast_changes() but its real
--      signature on this Postgres version is (topic_name, event_name, operation,
--      table_name, table_schema, new record, old record, level). It serializes
--      the *entire* NEW row to JSON, which would leak the generated tsvector
--      columns and make filtering by `kind` awkward. We instead call the
--      lower-level realtime.send(payload jsonb, event text, topic text, private
--      boolean) directly, which lets us hand-shape the payload and gate the
--      channel as private (so the realtime.messages SELECT policy is enforced).

BEGIN;

-- 1. events activity emitter ---------------------------------------------
CREATE OR REPLACE FUNCTION public.emit_admin_activity_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  payload jsonb;
BEGIN
  -- Allowlist filter; non-allowlisted events still commit, just no broadcast.
  -- page_views are NOT broadcast (D-03); aggregate rollups only.
  IF NEW.event_type NOT IN (
    'signup','login','paid_unlock','run_completed','stripe_checkout_completed','certificate_issued',
    'lesson_completed'
  ) THEN
    RETURN NULL;
  END IF;

  payload := jsonb_build_object(
    'kind',        'event',
    'id',          NEW.id,
    'occurred_at', NEW.occurred_at,
    'surface',     NEW.surface,
    'user_id',     NEW.user_id,
    'session_id',  NEW.session_id,
    'event_type',  NEW.event_type,
    'level',       NULL,
    'route',       NULL,
    'message',     NULL,
    'properties',  NEW.properties
  );

  -- realtime.send is the lower-level primitive realtime.broadcast_changes wraps.
  -- We use it directly so the custom payload JSON is preserved as-is (the wrapper
  -- expects record-typed NEW/OLD args and serializes the entire row including the
  -- generated tsvector column, which we do not want on the wire). private=true
  -- routes through realtime.messages and consults the SELECT policy below.
  PERFORM realtime.send(
    payload := payload,
    event   := 'new_activity',
    topic   := 'admin_activity_feed',
    private := true
  );

  RETURN NULL;
END;
$$;

-- 2. errors activity emitter ---------------------------------------------
CREATE OR REPLACE FUNCTION public.emit_admin_activity_error()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  payload jsonb;
BEGIN
  -- Only warn / error / fatal hit the activity feed.
  IF NEW.level NOT IN ('warn','error','fatal') THEN
    RETURN NULL;
  END IF;

  payload := jsonb_build_object(
    'kind',        'error',
    'id',          NEW.id,
    'occurred_at', NEW.occurred_at,
    'surface',     NEW.surface,
    'user_id',     NEW.user_id,
    'session_id',  NEW.session_id,
    'event_type',  NULL,
    'level',       NEW.level,
    'route',       NEW.route,
    'message',     NEW.message,
    'properties',  NEW.properties
  );

  -- realtime.send is the lower-level primitive realtime.broadcast_changes wraps.
  -- We use it directly so the custom payload JSON is preserved as-is (the wrapper
  -- expects record-typed NEW/OLD args and serializes the entire row including the
  -- generated tsvector column, which we do not want on the wire). private=true
  -- routes through realtime.messages and consults the SELECT policy below.
  PERFORM realtime.send(
    payload := payload,
    event   := 'new_activity',
    topic   := 'admin_activity_feed',
    private := true
  );

  RETURN NULL;
END;
$$;

-- 3. Triggers ------------------------------------------------------------
DROP TRIGGER IF EXISTS events_activity ON public.events;
CREATE TRIGGER events_activity
  AFTER INSERT ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.emit_admin_activity_event();

DROP TRIGGER IF EXISTS errors_activity ON public.errors;
CREATE TRIGGER errors_activity
  AFTER INSERT ON public.errors
  FOR EACH ROW EXECUTE FUNCTION public.emit_admin_activity_error();

-- 4. Realtime authorization ---------------------------------------------
-- Only admin JWT subscribes to this topic.
-- Supabase Realtime checks SELECT on realtime.messages for topic-scoped subscription.
DROP POLICY IF EXISTS admin_activity_feed_subscribe ON realtime.messages;
CREATE POLICY admin_activity_feed_subscribe ON realtime.messages
  FOR SELECT TO authenticated
  USING ( public.is_admin() );

COMMIT;
