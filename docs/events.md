# Events Reference (generated)

> Regenerate with `python scripts/codegen_events.py`. Do NOT hand-edit.

**Surfaces:** web-next, training, compare

## Activity-feed allowlist

`certificate_issued`, `lesson_completed`, `login`, `paid_unlock`, `run_completed`, `signup`, `stripe_checkout_completed`

## Event catalog

### `admin_audit_write_failed`

- **Surfaces:** web-next
- **Description:** Insert into admin_audit_log failed (RLS denial or schema drift). The legitimate admin action still succeeds; this event surfaces the forensic-trail gap so an operator can investigate without blocking the live admin path.

- **Required:** `{'user_id': 'uuid'}`
- **Optional:** `{'route': 'text', 'verb': 'text', 'action': 'text', 'error_message': 'text'}`

### `branded_email_send_failed`

- **Surfaces:** web-next, training
- **Description:** Sending a branded (Resend) email failed. The destructive write that triggered the email already succeeded; the email is courtesy.

- **Required:** `{'user_id': 'uuid'}`
- **Optional:** `{'org_id': 'uuid', 'template': 'text', 'error_message': 'text'}`

### `certificate_issued`

- **Surfaces:** training
- **Description:** Certificate issued on track completion.
- **Required:** `{'user_id': 'uuid', 'certificate_id': 'uuid'}`
- **Optional:** `-`

### `course_feedback_submitted`

- **Surfaces:** training
- **Description:** User submitted course-level feedback on the final section quiz result screen. rating is 1-5 stars; comment is a free-text "what would you change".

- **Required:** `{'user_id': 'uuid', 'course_id': 'text', 'rating': 'int'}`
- **Optional:** `{'has_comment': 'bool'}`

### `lesson_complete_persist_failed`

- **Surfaces:** training
- **Description:** Marking a lesson complete failed. The reader may have already shown the next-lesson affordance optimistically; this event lets admin reconcile completions the client thinks it persisted.

- **Required:** `{'user_id': 'uuid', 'lesson_id': 'text'}`
- **Optional:** `{'error_message': 'text'}`

### `lesson_completed`

- **Surfaces:** training
- **Description:** User completed a lesson.
- **Required:** `{'user_id': 'uuid', 'lesson_id': 'text'}`
- **Optional:** `-`

### `lesson_feedback_submitted`

- **Surfaces:** training
- **Description:** User submitted thumbs up/down feedback on a lesson section. Captured mid-lesson by the LessonFeedback widget. rating is -1 (down) or 1 (up).

- **Required:** `{'user_id': 'uuid', 'lesson_id': 'text', 'rating': 'int'}`
- **Optional:** `{'has_comment': 'bool'}`

### `lesson_started`

- **Surfaces:** training
- **Description:** User opened a lesson.
- **Required:** `{'user_id': 'uuid', 'lesson_id': 'text'}`
- **Optional:** `-`

### `login`

- **Surfaces:** web-next, training, compare
- **Description:** User completed login.
- **Required:** `{'user_id': 'uuid'}`
- **Optional:** `-`

### `logout`

- **Surfaces:** web-next, training, compare
- **Description:** User logged out.
- **Required:** `{'user_id': 'uuid'}`
- **Optional:** `-`

### `org_auto_join_failed`

- **Surfaces:** web-next
- **Description:** Domain-based or invite-based auto-join into an organization failed. Emitted from the OAuth callback after the user is already authenticated so the failure is non-fatal but observable.

- **Required:** `{'user_id': 'uuid'}`
- **Optional:** `{'org_id': 'uuid', 'kind': 'enum(domain,invite,invite_accept_update)', 'error_message': 'text'}`

### `paid_unlock`

- **Surfaces:** compare
- **Description:** User clicked unlock-full-report after teaser.
- **Required:** `{'user_id': 'uuid', 'run_id': 'uuid'}`
- **Optional:** `-`

### `password_reset`

- **Surfaces:** web-next
- **Description:** Password reset email requested.
- **Required:** `{'user_id': 'uuid'}`
- **Optional:** `-`

### `quiz_attempt_record_failed`

- **Surfaces:** training
- **Description:** Persisting a section quiz attempt failed. The quiz finale may have already rendered the optimistic celebration UI; this event lets admin reconcile attempts the client thinks it completed.

- **Required:** `{'user_id': 'uuid', 'lesson_id': 'text'}`
- **Optional:** `{'stage': 'enum(attempts_insert,progress_write)', 'error_message': 'text'}`

### `quiz_attempted`

- **Surfaces:** training
- **Description:** User submitted a quiz attempt.
- **Required:** `{'user_id': 'uuid', 'quiz_id': 'text'}`
- **Optional:** `-`

### `quiz_failed`

- **Surfaces:** training
- **Description:** Quiz attempt failed threshold.
- **Required:** `{'user_id': 'uuid', 'quiz_id': 'text'}`
- **Optional:** `-`

### `quiz_passed`

- **Surfaces:** training
- **Description:** Quiz attempt passed threshold.
- **Required:** `{'user_id': 'uuid', 'quiz_id': 'text'}`
- **Optional:** `-`

### `recovery_otp_attempts`

- **Surfaces:** web-next
- **Description:** Password-recovery OTP attempt observed by the per-IP rate limiter. Emitted on EVERY attempt (allowed or denied) so admin can detect bursts that partially evade per-Cloudflare-isolate counts.

- **Required:** `{'ip_hash': 'text', 'attempt_count': 'int'}`
- **Optional:** `{'allowed': 'bool', 'retry_after_sec': 'int'}`

### `report_shared`

- **Surfaces:** compare
- **Description:** User copied share link for a report.
- **Required:** `{'run_id': 'uuid'}`
- **Optional:** `-`

### `report_viewed`

- **Surfaces:** compare
- **Description:** Full report page rendered (post-unlock).
- **Required:** `{'run_id': 'uuid'}`
- **Optional:** `-`

### `run_completed`

- **Surfaces:** compare
- **Description:** Comparison run finished successfully.
- **Required:** `{'run_id': 'uuid'}`
- **Optional:** `{'competitor_count': 'int', 'duration_ms': 'int'}`

### `run_started`

- **Surfaces:** compare
- **Description:** Comparison run kicked off.
- **Required:** `{'run_id': 'uuid'}`
- **Optional:** `{'competitor_count': 'int'}`

### `signup`

- **Surfaces:** web-next, training
- **Description:** User completed signup form and verified email.
- **Required:** `{'user_id': 'uuid'}`
- **Optional:** `{'method': 'enum(email,google)'}`

### `stripe_checkout_completed`

- **Surfaces:** compare
- **Description:** Stripe checkout session.completed webhook processed.
- **Required:** `{'run_id': 'uuid'}`
- **Optional:** `{'amount_cents': 'int', 'currency': 'text'}`

### `stripe_checkout_started`

- **Surfaces:** compare
- **Description:** Stripe checkout session created.
- **Required:** `{'run_id': 'uuid'}`
- **Optional:** `-`

### `teaser_viewed`

- **Surfaces:** compare
- **Description:** Teaser (partial report) rendered for user.
- **Required:** `{'run_id': 'uuid'}`
- **Optional:** `-`

### `verify_email`

- **Surfaces:** web-next
- **Description:** Email verification link clicked.
- **Required:** `{'user_id': 'uuid'}`
- **Optional:** `-`

