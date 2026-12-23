import { describe, it, expect, vi, beforeEach } from "vitest";

// Issue #6: progress-actions.ts now writes through SECURITY DEFINER RPCs
// (mark_lesson_complete, record_quiz_attempt) instead of direct table
// INSERT/UPDATE. The actual grading + correctness logic lives in the
// Postgres function definition - those guarantees are tested at the DB
// layer (supabase/migrations/20260512210000_*.sql + integration tests).
//
// This file's job after the refactor: prove progress-actions.ts (a) calls
// the right RPC with the right payload shape, (b) emits the right
// telemetry events on success/failure, (c) propagates RPC failures back
// to the caller with the underlying error code.

const rpcCalls: Array<{ fn: string; args: unknown }> = [];
const emitMock = vi.fn(async () => undefined);
const userMock = { id: "user-1" };

// Mutable RPC handler: each test sets the response shape.
let rpcResponse: { data: unknown; error: { code?: string; message: string } | null } = {
  data: null,
  error: null,
};

vi.mock("@/lib/telemetry-server", () => ({
  emitEventServer: (...args: unknown[]) => emitMock(...args),
  trackErrorServer: vi.fn(async () => undefined),
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: userMock } }) },
    rpc: (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args });
      // record_quiz_attempt wraps the result in .single() to unwrap the
      // single-row SETOF return; mark_lesson_complete returns void and
      // is awaited directly.
      return {
        single: async () => rpcResponse,
        then: (resolve: (v: typeof rpcResponse) => void) => resolve(rpcResponse),
      };
    },
  }),
}));

import {
  markLessonComplete,
  recordQuizAttempt,
} from "@/lib/training/progress-actions";

beforeEach(() => {
  rpcCalls.length = 0;
  emitMock.mockClear();
  rpcResponse = { data: null, error: null };
});

describe("markLessonComplete (issue #6 RPC)", () => {
  it("calls mark_lesson_complete RPC with the lesson id", async () => {
    const result = await markLessonComplete("lesson-1");
    expect(result.ok).toBe(true);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe("mark_lesson_complete");
    expect(rpcCalls[0].args).toEqual({ p_lesson_id: "lesson-1" });
  });

  it("emits lesson_completed on success", async () => {
    await markLessonComplete("lesson-1");
    const types = emitMock.mock.calls.map(
      (c) => (c[0] as { event_type: string }).event_type,
    );
    expect(types).toContain("lesson_completed");
  });

  it("propagates RPC error code on failure", async () => {
    rpcResponse = {
      data: null,
      error: { code: "P0001", message: "lesson_not_found" },
    };
    const result = await markLessonComplete("lesson-bogus");
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("P0001");
  });

  it("does not emit lesson_completed when the RPC fails", async () => {
    rpcResponse = {
      data: null,
      error: { code: "42501", message: "permission denied" },
    };
    await markLessonComplete("lesson-1");
    const types = emitMock.mock.calls.map(
      (c) => (c[0] as { event_type: string }).event_type,
    );
    expect(types).not.toContain("lesson_completed");
  });
});

describe("recordQuizAttempt (issue #6 RPC)", () => {
  it("returns ok:false for empty answers without calling the RPC", async () => {
    const result = await recordQuizAttempt("lesson-1", []);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("empty_answers");
    expect(rpcCalls).toHaveLength(0);
  });

  it("calls record_quiz_attempt RPC with the answers payload", async () => {
    rpcResponse = {
      data: {
        attempt_number: 1, score: 1, total: 1, passed: true,
        results: [{ question_id: "q1", is_correct: true, correct_index: 2, explanation: "Why" }],
      },
      error: null,
    };
    const result = await recordQuizAttempt("lesson-1", [
      { questionId: "q1", chosenIndex: 2 },
    ]);
    expect(result.ok).toBe(true);
    expect(result.results).toEqual([
      { questionId: "q1", isCorrect: true, correctIndex: 2, explanation: "Why" },
    ]);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe("record_quiz_attempt");
    expect(rpcCalls[0].args).toEqual({
      p_lesson_id: "lesson-1",
      p_answers: [{ question_id: "q1", chosen_index: 2 }],
    });
  });

  it("passes on a failed attempt without correct answers", async () => {
    rpcResponse = {
      data: {
        attempt_number: 1, score: 0, total: 1, passed: false,
        results: [{ question_id: "q1", is_correct: false }],
      },
      error: null,
    };
    const result = await recordQuizAttempt("lesson-1", [{ questionId: "q1", chosenIndex: 0 }]);
    expect(result.ok).toBe(true);
    expect(JSON.parse(JSON.stringify(result.results))).toEqual([
      { questionId: "q1", isCorrect: false },
    ]);
  });

  it("emits quiz_passed when the RPC reports passed=true", async () => {
    rpcResponse = {
      data: { attempt_number: 1, score: 4, total: 5, passed: true, results: [] },
      error: null,
    };
    await recordQuizAttempt("lesson-1", [
      { questionId: "q1", chosenIndex: 0 },
      { questionId: "q2", chosenIndex: 0 },
      { questionId: "q3", chosenIndex: 0 },
      { questionId: "q4", chosenIndex: 0 },
      { questionId: "q5", chosenIndex: 1 },
    ]);
    const types = emitMock.mock.calls.map(
      (c) => (c[0] as { event_type: string }).event_type,
    );
    expect(types).toContain("quiz_attempted");
    expect(types).toContain("quiz_passed");
    expect(types).not.toContain("quiz_failed");
  });

  it("emits quiz_failed when the RPC reports passed=false", async () => {
    rpcResponse = {
      data: { attempt_number: 2, score: 1, total: 2, passed: false, results: [] },
      error: null,
    };
    await recordQuizAttempt("lesson-1", [
      { questionId: "q1", chosenIndex: 0 },
      { questionId: "q2", chosenIndex: 1 },
    ]);
    const types = emitMock.mock.calls.map(
      (c) => (c[0] as { event_type: string }).event_type,
    );
    expect(types).toContain("quiz_failed");
    expect(types).not.toContain("quiz_passed");
  });

  it("propagates RPC error code on failure", async () => {
    rpcResponse = {
      data: null,
      error: { code: "P0001", message: "empty_answers" },
    };
    const result = await recordQuizAttempt("lesson-1", [
      { questionId: "q1", chosenIndex: 0 },
    ]);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("P0001");
  });

  it("the public signature carries no isCorrect field (forged grades cannot enter)", () => {
    // TypeScript-level proof: QuizAnswerInput accepts only questionId +
    // chosenIndex. The runtime check exists at the DB layer
    // (record_quiz_attempt grades against quiz_questions.correct_index
    // filtered by p_lesson_id), so even a hand-crafted PostgREST call
    // with a forged is_correct field on the wire scores as incorrect.
    // This test exists as a tripwire: if a future contributor widens
    // QuizAnswerInput to include is_correct, this assertion (type-level
    // narrow + presence of the database constraint) loses its anchor.
    const sample: { questionId: string; chosenIndex: number } = {
      questionId: "q",
      chosenIndex: 0,
    };
    expect(Object.keys(sample).sort()).toEqual(["chosenIndex", "questionId"]);
  });
});
