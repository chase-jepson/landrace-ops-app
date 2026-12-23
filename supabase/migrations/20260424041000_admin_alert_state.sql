-- Phase 33 (Plan 33-03) — Alert condition state (D-09 dedup + SC #13).
-- Tracks whether each of the 3 alert conditions is currently firing,
-- so the Edge Function only emails on transitions (off → on), not every tick.
BEGIN;

CREATE TABLE IF NOT EXISTS public.alert_conditions_state (
  condition_key      text PRIMARY KEY,
  currently_firing   boolean NOT NULL DEFAULT false,
  last_fired_at      timestamptz,
  last_checked_at    timestamptz,
  last_payload       jsonb
);

ALTER TABLE public.alert_conditions_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_conditions_state FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS alert_state_admin ON public.alert_conditions_state;
CREATE POLICY alert_state_admin ON public.alert_conditions_state
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Seed the conditions
INSERT INTO public.alert_conditions_state (condition_key, currently_firing)
VALUES
  ('stripe_dispute_created',    false),
  ('paid_run_failed',           false),
  ('api_5xx_rate_high',         false)
ON CONFLICT (condition_key) DO NOTHING;

COMMIT;
