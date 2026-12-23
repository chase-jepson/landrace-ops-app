import { describe, it, expect, vi, beforeEach } from "vitest";

// Issue #17: feedback-actions writes lesson_feedback / course_feedback via
// supabase-js .from().upsert() (own-row writes; RLS guards user_id). Tests
// pin the table name + payload shape + telemetry side-effects.

interface UpsertCall {
  table: string;
  row: Record<string, unknown>;
  opts: Record<string, unknown> | undefined;
}

const upsertCalls: UpsertCall[] = [];
const emitMock = vi.fn(async () => undefined);
const trackErrorMock = vi.fn(async () => undefined);

let nextUpsertError: { code?: string; message: string } | null = null;
let nextUser: { id: string } | null = { id: "user-1" };

vi.mock("@/lib/telemetry-server", () => ({
  emitEventServer: (...args: unknown[]) => emitMock(...args),
  trackErrorServer: (...args: unknown[]) => trackErrorMock(...args),
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: nextUser } }) },
    from: (table: string) => ({
      upsert: async (row: Record<string, unknown>, opts: Record<string, unknown>) => {
        upsertCalls.push({ table, row, opts });
        return { error: nextUpsertError };
      },
    }),
  }),
}));

import {
  submitLessonFeedback,
  submitCourseFeedback,
} from "@/lib/training/feedback-actions";

beforeEach(() => {
  upsertCalls.length = 0;
  emitMock.mockClear();
  trackErrorMock.mockClear();
  nextUpsertError = null;
  nextUser = { id: "user-1" };
});

describe("submitLessonFeedback", () => {
  it("upserts lesson_feedback with the user id, rating, and comment", async () => {
    const result = await submitLessonFeedback("lesson-1", 1, "loved it");
    expect(result.ok).toBe(true);
    expect(upsertCalls).toHaveLength(1);
    expect(upsertCalls[0].table).toBe("lesson_feedback");
    expect(upsertCalls[0].row).toMatchObject({
      user_id: "user-1",
      lesson_id: "lesson-1",
      rating: 1,
      comment: "loved it",
    });
    expect(upsertCalls[0].opts).toEqual({ onConflict: "user_id,lesson_id" });
  });

  it("normalizes empty / whitespace comment to null", async () => {
    await submitLessonFeedback("lesson-1", -1, "   ");
    expect(upsertCalls[0].row.comment).toBeNull();
  });

  it("rejects invalid rating values", async () => {
    const result = await submitLessonFeedback("lesson-1", 5, null);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("invalid_rating");
    expect(upsertCalls).toHaveLength(0);
  });

  it("no-ops for anonymous users", async () => {
    nextUser = null;
    const result = await submitLessonFeedback("lesson-1", 1, null);
    expect(result.ok).toBe(true);
    expect(upsertCalls).toHaveLength(0);
    expect(emitMock).not.toHaveBeenCalled();
  });

  it("emits lesson_feedback_submitted on success", async () => {
    await submitLessonFeedback("lesson-1", 1, "yes");
    const types = emitMock.mock.calls.map(
      (c) => (c[0] as { event_type: string }).event_type
    );
    expect(types).toContain("lesson_feedback_submitted");
  });

  it("propagates supabase error code on failure", async () => {
    nextUpsertError = { code: "42501", message: "RLS denied" };
    const result = await submitLessonFeedback("lesson-1", 1, null);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("42501");
  });
});

describe("submitCourseFeedback", () => {
  it("upserts course_feedback with the user id, rating, and comment", async () => {
    const result = await submitCourseFeedback("course-1", 4, "great pacing");
    expect(result.ok).toBe(true);
    expect(upsertCalls).toHaveLength(1);
    expect(upsertCalls[0].table).toBe("course_feedback");
    expect(upsertCalls[0].row).toMatchObject({
      user_id: "user-1",
      course_id: "course-1",
      rating: 4,
      comment: "great pacing",
    });
    expect(upsertCalls[0].opts).toEqual({ onConflict: "user_id,course_id" });
  });

  it("rejects ratings outside 1-5", async () => {
    const tooHigh = await submitCourseFeedback("course-1", 6, null);
    expect(tooHigh.ok).toBe(false);
    expect(tooHigh.reason).toBe("invalid_rating");
    const tooLow = await submitCourseFeedback("course-1", 0, null);
    expect(tooLow.ok).toBe(false);
    expect(tooLow.reason).toBe("invalid_rating");
    expect(upsertCalls).toHaveLength(0);
  });

  it("no-ops for anonymous users", async () => {
    nextUser = null;
    const result = await submitCourseFeedback("course-1", 5, null);
    expect(result.ok).toBe(true);
    expect(upsertCalls).toHaveLength(0);
  });

  it("emits course_feedback_submitted on success", async () => {
    await submitCourseFeedback("course-1", 5, null);
    const types = emitMock.mock.calls.map(
      (c) => (c[0] as { event_type: string }).event_type
    );
    expect(types).toContain("course_feedback_submitted");
  });
});
