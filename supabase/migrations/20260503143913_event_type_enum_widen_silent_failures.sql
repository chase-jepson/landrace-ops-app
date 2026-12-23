-- Add six event types for failures that used to be logged as plain text.
-- The list matches events/schema.yaml.

BEGIN;

ALTER TYPE public.event_type_enum ADD VALUE IF NOT EXISTS 'org_auto_join_failed';
ALTER TYPE public.event_type_enum ADD VALUE IF NOT EXISTS 'admin_audit_write_failed';
ALTER TYPE public.event_type_enum ADD VALUE IF NOT EXISTS 'quiz_attempt_record_failed';
ALTER TYPE public.event_type_enum ADD VALUE IF NOT EXISTS 'lesson_complete_persist_failed';
ALTER TYPE public.event_type_enum ADD VALUE IF NOT EXISTS 'branded_email_send_failed';
ALTER TYPE public.event_type_enum ADD VALUE IF NOT EXISTS 'recovery_otp_attempts';

COMMIT;

BEGIN;

ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS events_event_type_check;

ALTER TABLE public.events
  ADD CONSTRAINT events_event_type_check
  CHECK (event_type IN (
    'admin_audit_write_failed',
    'branded_email_send_failed',
    'certificate_issued',
    'lesson_complete_persist_failed',
    'lesson_completed',
    'lesson_started',
    'login',
    'logout',
    'org_auto_join_failed',
    'paid_unlock',
    'password_reset',
    'quiz_attempt_record_failed',
    'quiz_attempted',
    'quiz_failed',
    'quiz_passed',
    'recovery_otp_attempts',
    'report_shared',
    'report_viewed',
    'run_completed',
    'run_started',
    'signup',
    'stripe_checkout_completed',
    'stripe_checkout_started',
    'teaser_viewed',
    'verify_email'
  ));

COMMIT;
