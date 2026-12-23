-- Rebuild user_metrics every hour.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

DO $$
DECLARE
  jid bigint;
BEGIN
  FOR jid IN
    SELECT jobid FROM cron.job WHERE jobname = 'refresh_user_metrics'
  LOOP
    PERFORM cron.unschedule(jid);
  END LOOP;
END $$;

SELECT cron.schedule(
  'refresh_user_metrics',
  '5 * * * *',
  $cron$SELECT public.refresh_user_metrics();$cron$
);

COMMIT;
