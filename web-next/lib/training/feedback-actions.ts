"use server";

import { createServerClient } from "@/lib/supabase-server";
import { emitEventServer, trackErrorServer } from "@/lib/telemetry-server";

export interface SubmitLessonFeedbackResult {
  ok: boolean;
  reason?: string;
}

export interface SubmitCourseFeedbackResult {
  ok: boolean;
  reason?: string;
}

const COMMENT_MAX_CHARS = 2000;
const LESSON_RATINGS = [-1, 1] as const;
type LessonRating = (typeof LESSON_RATINGS)[number];
const COURSE_RATINGS = [1, 2, 3, 4, 5] as const;
type CourseRating = (typeof COURSE_RATINGS)[number];

function sanitizeComment(comment: string | null | undefined): string | null {
  if (comment === null || comment === undefined) return null;
  const trimmed = comment.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, COMMENT_MAX_CHARS);
}

/**
 * Persist a thumbs up/down on a lesson, with an optional one-line comment.
 *
 * No-op for anonymous users. Idempotent per (user_id, lesson_id) - re-submitting
 * overwrites the prior row so the table reflects current sentiment, not a
 * stream of edits. The unique constraint + onConflict makes this safe under
 * concurrent submits (a double-tap on the thumbs button).
 *
 * The has_comment property on the telemetry event lets QA dashboards filter
 * "show me low-rated lessons with comments" without joining back to the
 * feedback row.
 */
export async function submitLessonFeedback(
  lessonId: string,
  rating: number,
  comment: string | null = null
): Promise<SubmitLessonFeedbackResult> {
  if (!LESSON_RATINGS.includes(rating as LessonRating)) {
    return { ok: false, reason: "invalid_rating" };
  }

  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return { ok: true };

  const cleanComment = sanitizeComment(comment);

  const { error } = await supabase
    .from("lesson_feedback")
    .upsert(
      {
        user_id: user.id,
        lesson_id: lessonId,
        rating,
        comment: cleanComment,
        updated_at: new Date().toISOString()
      },
      { onConflict: "user_id,lesson_id" }
    );

  if (error) {
    console.error("[submitLessonFeedback] upsert failed:", {
      user_id: user.id,
      lesson_id: lessonId,
      code: error.code,
      msg: error.message
    });
    await trackErrorServer({
      level: "error",
      surface: "training",
      message: "lesson_feedback_persist_failed",
      user_id: user.id,
      properties: { lesson_id: lessonId, code: error.code }
    });
    return { ok: false, reason: error.code };
  }

  await emitEventServer({
    event_type: "lesson_feedback_submitted",
    surface: "training",
    user_id: user.id,
    properties: {
      lesson_id: lessonId,
      rating,
      has_comment: cleanComment !== null
    }
  });

  return { ok: true };
}

/**
 * Persist a 1-5 star course rating with an optional free-text comment.
 *
 * No-op for anonymous users. Idempotent per (user_id, course_id) - same
 * upsert pattern as lesson feedback. Captured on the final section-quiz
 * result screen (the natural seam when the user has just experienced the
 * whole course).
 */
export async function submitCourseFeedback(
  courseId: string,
  rating: number,
  comment: string | null = null
): Promise<SubmitCourseFeedbackResult> {
  if (!COURSE_RATINGS.includes(rating as CourseRating)) {
    return { ok: false, reason: "invalid_rating" };
  }

  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return { ok: true };

  const cleanComment = sanitizeComment(comment);

  const { error } = await supabase
    .from("course_feedback")
    .upsert(
      {
        user_id: user.id,
        course_id: courseId,
        rating,
        comment: cleanComment,
        updated_at: new Date().toISOString()
      },
      { onConflict: "user_id,course_id" }
    );

  if (error) {
    console.error("[submitCourseFeedback] upsert failed:", {
      user_id: user.id,
      course_id: courseId,
      code: error.code,
      msg: error.message
    });
    await trackErrorServer({
      level: "error",
      surface: "training",
      message: "course_feedback_persist_failed",
      user_id: user.id,
      properties: { course_id: courseId, code: error.code }
    });
    return { ok: false, reason: error.code };
  }

  await emitEventServer({
    event_type: "course_feedback_submitted",
    surface: "training",
    user_id: user.id,
    properties: {
      course_id: courseId,
      rating,
      has_comment: cleanComment !== null
    }
  });

  return { ok: true };
}
