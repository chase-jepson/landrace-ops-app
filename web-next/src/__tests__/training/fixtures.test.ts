import { describe, it, expect } from "vitest";
import {
  COURSE_FIXTURE,
  LESSON_FIXTURE,
  buildQuestionPool,
  USER_A_ID,
  USER_B_ID,
} from "./fixtures";
import { mockServerClient } from "./supabase-test-client";

describe("Phase 30 Wave 0 fixtures", () => {
  it("exposes core course fixture with is_prerequisite=true", () => {
    expect(COURSE_FIXTURE.is_prerequisite).toBe(true);
    expect(COURSE_FIXTURE.type).toBe("core");
  });

  it("question pool has exactly 20 items with 4 options each", () => {
    const pool = buildQuestionPool();
    expect(pool).toHaveLength(20);
    expect(
      pool.every(
        (q) =>
          q.options.length === 4 &&
          q.correct_index >= 0 &&
          q.correct_index <= 3,
      ),
    ).toBe(true);
  });

  it("two distinct user ids are exported for RLS tests", () => {
    expect(USER_A_ID).not.toBe(USER_B_ID);
  });

  it("mockServerClient returns an auth.getUser function", async () => {
    const client = mockServerClient({ user: { id: USER_A_ID } });
    const { data } = await client.auth.getUser();
    expect(data.user?.id).toBe(USER_A_ID);
  });

  it("LESSON_FIXTURE references COURSE_FIXTURE.id", () => {
    expect(LESSON_FIXTURE.course_id).toBe(COURSE_FIXTURE.id);
  });
});
