-- Phase 36: unschedule stripe_reconcile_daily cron job.
--
-- Why: The stripe-reconcile Edge Function diffs Stripe Balance Transactions
-- against public.stripe_payments. Phase 36 dropped stripe_payments and
-- replaced it with a generic `payments` table. Authorize.net does not have
-- a settlement-batch parity API equivalent to Stripe's balance_transactions,
-- so the function is parked until reconciliation is rebuilt for the new
-- processor. The Edge Function code is left in place as dead code; this
-- migration just prevents the daily cron from firing it and 500ing.

BEGIN;

DO $$
DECLARE
  existing_job bigint;
BEGIN
  FOR existing_job IN
    SELECT jobid FROM cron.job WHERE jobname = 'stripe_reconcile_daily'
  LOOP
    PERFORM cron.unschedule(existing_job);
  END LOOP;
END$$;

COMMIT;
