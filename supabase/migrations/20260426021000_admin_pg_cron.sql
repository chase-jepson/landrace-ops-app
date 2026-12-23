-- Phase 33 (Plan 33-08) -- pg_cron schedules (D-04, D-07, D-09).
-- Depends on: 20260426020000_admin_rollup_functions.sql (rollup_hourly, rollup_daily).
-- Edge Function schedules (send_alerts, reconcile_stripe) are added in plan 33-13
-- after the Edge Functions themselves are deployed and a service_role vault entry exists.

BEGIN;

-- pg_cron extension (Supabase ships it; idempotent in case the migration is replayed
-- against a fresh project). Lives in pg_catalog per Supabase's standard install path.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

-- Idempotent: unschedule any prior version by name, then reschedule. Re-running this
-- migration will not double-schedule jobs.
DO $$
DECLARE
  jid bigint;
BEGIN
  FOR jid IN
    SELECT jobid
    FROM cron.job
    WHERE jobname IN ('rollup_hourly','rollup_daily')
  LOOP
    PERFORM cron.unschedule(jid);
  END LOOP;
END $$;

SELECT cron.schedule(
  'rollup_hourly',
  '*/5 * * * *',
  $cron$SELECT public.rollup_hourly();$cron$
);

SELECT cron.schedule(
  'rollup_daily',
  '10 0 * * *',
  $cron$SELECT public.rollup_daily();$cron$
);

COMMIT;
