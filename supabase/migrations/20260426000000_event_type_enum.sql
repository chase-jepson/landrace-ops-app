-- GENERATED FILE -- DO NOT EDIT. Source: events/schema.yaml
-- Phase 33 -- event_type enum used as the CHECK target for events.event_type.
-- Adding: ALTER TYPE event_type_enum ADD VALUE IF NOT EXISTS '<new>';
-- Removing: bespoke migration (map old->new, rewrite CHECK).

BEGIN;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'event_type_enum') THEN
    CREATE TYPE public.event_type_enum AS ENUM ('admin_audit_write_failed', 'branded_email_send_failed', 'certificate_issued', 'course_feedback_submitted', 'lesson_complete_persist_failed', 'lesson_completed', 'lesson_feedback_submitted', 'lesson_started', 'login', 'logout', 'org_auto_join_failed', 'paid_unlock', 'password_reset', 'quiz_attempt_record_failed', 'quiz_attempted', 'quiz_failed', 'quiz_passed', 'recovery_otp_attempts', 'report_shared', 'report_viewed', 'run_completed', 'run_started', 'signup', 'stripe_checkout_completed', 'stripe_checkout_started', 'teaser_viewed', 'verify_email');
  END IF;
END $$;

-- Attach CHECK to events.event_type (deferred vs creating column of enum type --
-- keeps existing column shape stable; easier to extend via ADD VALUE).
ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS events_event_type_check;
ALTER TABLE public.events
  ADD CONSTRAINT events_event_type_check
  CHECK (event_type IN ('admin_audit_write_failed', 'branded_email_send_failed', 'certificate_issued', 'course_feedback_submitted', 'lesson_complete_persist_failed', 'lesson_completed', 'lesson_feedback_submitted', 'lesson_started', 'login', 'logout', 'org_auto_join_failed', 'paid_unlock', 'password_reset', 'quiz_attempt_record_failed', 'quiz_attempted', 'quiz_failed', 'quiz_passed', 'recovery_otp_attempts', 'report_shared', 'report_viewed', 'run_completed', 'run_started', 'signup', 'stripe_checkout_completed', 'stripe_checkout_started', 'teaser_viewed', 'verify_email'));

COMMIT;
