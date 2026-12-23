-- PR 5.2 / #154 — surface email send failures via alert_conditions_state.
-- Without this, RESEND_API_KEY outages produce no admin signal until
-- a user complains. Now: any failed send flips this condition's
-- currently_firing = true, with the last_payload carrying run_id, kind,
-- and the error string.

INSERT INTO public.alert_conditions_state (condition_key, currently_firing)
VALUES ('email_send_failed', false)
ON CONFLICT (condition_key) DO NOTHING;
