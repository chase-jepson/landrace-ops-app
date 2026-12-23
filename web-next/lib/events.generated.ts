// GENERATED FILE -- DO NOT EDIT. Source: events/schema.yaml
import { z } from 'zod';

export const EVENT_TYPES = ["admin_audit_write_failed", "branded_email_send_failed", "certificate_issued", "course_feedback_submitted", "lesson_complete_persist_failed", "lesson_completed", "lesson_feedback_submitted", "lesson_started", "login", "logout", "org_auto_join_failed", "paid_unlock", "password_reset", "quiz_attempt_record_failed", "quiz_attempted", "quiz_failed", "quiz_passed", "recovery_otp_attempts", "report_shared", "report_viewed", "run_completed", "run_started", "signup", "stripe_checkout_completed", "stripe_checkout_started", "teaser_viewed", "verify_email"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const SURFACES = ["web-next", "training", "compare"] as const;
export type Surface = (typeof SURFACES)[number];

export const ACTIVITY_FEED_ALLOWLIST = ["certificate_issued", "lesson_completed", "login", "paid_unlock", "run_completed", "signup", "stripe_checkout_completed"] as const;

export const EventSchema = z.object({
  event_type:  z.enum(EVENT_TYPES),
  surface:     z.enum(SURFACES),
  user_id:     z.string().uuid().nullable().optional(),
  session_id:  z.string().uuid(),
  occurred_at: z.string().datetime().optional(),
  properties:  z.record(z.string(), z.unknown()).default({}),
});
export type EventInput = z.infer<typeof EventSchema>;

export const PageViewSchema = z.object({
  surface:     z.enum(SURFACES),
  user_id:     z.string().uuid().nullable().optional(),
  session_id:  z.string().uuid(),
  route:       z.string().min(1),
  referrer:    z.string().optional(),
  utm_source:  z.string().optional(),
  utm_medium:  z.string().optional(),
  utm_campaign:z.string().optional(),
  utm_term:    z.string().optional(),
  utm_content: z.string().optional(),
});
export type PageViewInput = z.infer<typeof PageViewSchema>;
