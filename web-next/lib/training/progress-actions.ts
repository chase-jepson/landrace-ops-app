"use server";

import { createServerClient } from "@/lib/supabase-server";
import type { GradedAnswer } from "./types";
import { emitEventServer, trackErrorServer } from "@/lib/telemetry-server";

export interface MarkLessonCompleteResult {
  ok: boolean;
  reason?: string;
}

/**
 * Mark a lesson as completed for the signed-in user.
 *
 * No-op when no Supabase session exists, anonymous users keep reading
 * without friction. Idempotent: an already-completed lesson is left alone
 * (we don't re-stamp `completed_at` on every visit).
 *
 * Used by the lesson reader when the user reaches the final section.
 *
 * Returns `{ok: true}` on success (including the no-op anon and
 * already-completed cases). Returns `{ok: false, reason}` with the
 * underlying PostgREST error code on persistence failure so the caller can
 * surface a "we couldn't save your progress" message instead of silently
 * leaving the user with an inconsistent local state.
 */
export async function markLessonComplete(lessonId: string): Promise<MarkLessonCompleteResult> {
  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return { ok: true };

  // The database function is the only way to write progress. It is idempotent:
  // a repeated call keeps the first completed_at.
  const { error: writeErr } = await supabase.rpc("mark_lesson_complete", {
    p_lesson_id: lessonId,
  });

  if (writeErr) {
    console.error("[markLessonComplete] user_progress write failed:", {
      user_id: user.id,
      lesson_id: lessonId,
      code: writeErr.code,
      msg: writeErr.message
    });
    await trackErrorServer({
      level: "error",
      surface: "training",
      message: "lesson_complete_persist_failed",
      user_id: user.id,
      properties: { lesson_id: lessonId, code: writeErr.code }
    });
    await emitEventServer({
      event_type: "lesson_complete_persist_failed",
      surface: "training",
      user_id: user.id,
      properties: {
        lesson_id: lessonId,
        error_message: writeErr.message
      }
    });
    return { ok: false, reason: writeErr.code };
  }

  // Phase 33-10: emit lesson_completed exactly once per (user, lesson). The
  // existing?.completed_at short-circuit above guarantees we do not double-emit
  // on repeat visits. Surface = "training" because Operations Academy is a
  // distinct surface in the canonical event taxonomy.
  await emitEventServer({
    event_type: "lesson_completed",
    surface: "training",
    user_id: user.id,
    properties: { lesson_id: lessonId },
  });
  return { ok: true };
}

interface QuizAnswerInput {
  questionId: string;
  chosenIndex: number;
}

/**
 * Save one complete section-quiz attempt and return its result.
 *
 * The database function record_quiz_attempt() grades the answers. The browser
 * never has the answer key: the correct answers come back only here, and only
 * after a passed attempt. A failed attempt says which questions were wrong.
 */
export async function recordQuizAttempt(
  lessonId: string,
  answers: QuizAnswerInput[]
): Promise<{ ok: boolean; reason?: string; attemptNumber?: number; score?: number; total?: number; results?: GradedAnswer[] }> {
  if (answers.length === 0) return { ok: false, reason: "empty_answers" };

  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "no_user" };

  const rpcAnswers = answers.map((a) => ({
    question_id: a.questionId,
    chosen_index: a.chosenIndex,
  }));

  const { data, error: rpcErr } = await supabase
    .rpc("record_quiz_attempt", {
      p_lesson_id: lessonId,
      p_answers: rpcAnswers,
    })
    .single();

  if (rpcErr) {
    console.error("[recordQuizAttempt] record_quiz_attempt RPC failed:", {
      user_id: user.id,
      lesson_id: lessonId,
      code: rpcErr.code,
      msg: rpcErr.message,
    });
    await trackErrorServer({
      level: "error",
      surface: "training",
      message: "quiz_attempt_record_failed",
      user_id: user.id,
      properties: { lesson_id: lessonId, code: rpcErr.code, stage: "rpc_call" },
    });
    await emitEventServer({
      event_type: "quiz_attempt_record_failed",
      surface: "training",
      user_id: user.id,
      properties: {
        lesson_id: lessonId,
        stage: "rpc_call",
        error_message: rpcErr.message,
      },
    });
    return { ok: false, reason: rpcErr.code };
  }

  const result = data as {
    attempt_number: number;
    score: number;
    total: number;
    passed: boolean;
    results: {
      question_id: string;
      is_correct: boolean;
      correct_index?: number;
      explanation?: string | null;
    }[];
  };

  // Phase 33-10: emit quiz_attempted + quiz_passed/quiz_failed. Per the
  // schema, quiz_attempted ALWAYS emits; pass/fail emits ride alongside it
  // so admin can compute pass-rates from a single event_type filter.
  await emitEventServer({
    event_type: "quiz_attempted",
    surface: "training",
    user_id: user.id,
    properties: {
      lesson_id: lessonId,
      attempt_number: result.attempt_number,
      score: result.score,
      total: result.total,
    },
  });
  await emitEventServer({
    event_type: result.passed ? "quiz_passed" : "quiz_failed",
    surface: "training",
    user_id: user.id,
    properties: {
      lesson_id: lessonId,
      attempt_number: result.attempt_number,
      score: result.score,
      total: result.total,
    },
  });

  return {
    ok: true,
    attemptNumber: result.attempt_number,
    score: result.score,
    total: result.total,
    results: result.results.map((r) => ({
      questionId: r.question_id,
      isCorrect: r.is_correct,
      correctIndex: r.correct_index,
      explanation: r.explanation,
    })),
  };
}
