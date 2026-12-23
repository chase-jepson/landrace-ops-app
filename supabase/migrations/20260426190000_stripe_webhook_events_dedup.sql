-- One row for each processed webhook event, so that a retry has no effect.
-- A later migration replaces this table.

BEGIN;

CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
    event_id    text        PRIMARY KEY,
    event_type  text        NOT NULL,
    livemode    boolean     NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stripe_webhook_events_received_at_idx
    ON public.stripe_webhook_events (received_at DESC);

REVOKE ALL ON public.stripe_webhook_events FROM anon, authenticated;

COMMIT;
