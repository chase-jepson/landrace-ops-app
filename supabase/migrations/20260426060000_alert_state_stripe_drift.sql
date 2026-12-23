-- Phase 33 Plan 12 — Seed the stripe_drift condition.
--
-- 33-03 seeded 3 alert conditions (stripe_dispute_created, paid_run_failed,
-- api_5xx_rate_high). The stripe-reconcile Edge
-- Function adds a 4th key 'stripe_drift' that flips when the nightly
-- reconcile finds material drift between Stripe and stripe_payments.
--
-- The Edge Function uses UPSERT and would create the row on first run, but
-- pre-seeding ensures the row exists for /admin/alerts list queries before
-- the cron has fired even once.
BEGIN;

INSERT INTO public.alert_conditions_state (condition_key, currently_firing)
VALUES ('stripe_drift', false)
ON CONFLICT (condition_key) DO NOTHING;

COMMIT;
