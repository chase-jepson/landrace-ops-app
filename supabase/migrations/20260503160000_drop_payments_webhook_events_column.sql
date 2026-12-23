-- Drop payments.webhook_events. payment_event_audit replaces it.

alter table public.payments drop column if exists webhook_events;
