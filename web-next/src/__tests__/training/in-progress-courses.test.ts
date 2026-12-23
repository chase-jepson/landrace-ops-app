import { describe, it, expect } from "vitest";
import {
  shapeInProgressCourses,
  type ProgressRow,
  type CourseMetaRow,
  type LessonRowForProgress
} from "@/lib/training/queries";

// Two courses: "alpha" (3 lessons) and "beta" (2 lessons).
const COURSES: CourseMetaRow[] = [
  { id: "c-alpha", slug: "alpha", title: "Alpha" },
  { id: "c-beta", slug: "beta", title: "Beta" }
];
const LESSONS: LessonRowForProgress[] = [
  { id: "a1", course_id: "c-alpha", slug: "a-one", order: 0 },
  { id: "a2", course_id: "c-alpha", slug: "a-two", order: 1 },
  { id: "a3", course_id: "c-alpha", slug: "a-three", order: 2 },
  { id: "b1", course_id: "c-beta", slug: "b-one", order: 0 },
  { id: "b2", course_id: "c-beta", slug: "b-two", order: 1 }
];

function prog(lesson_id: string, completed: boolean, updated_at: string): ProgressRow {
  return { lesson_id, completed_at: completed ? updated_at : null, updated_at };
}

describe("shapeInProgressCourses", () => {
  it("includes only started-but-unfinished courses with resume = first incomplete by order", () => {
    // alpha: a1 done, a2/a3 not -> started, resume a2.
    const out = shapeInProgressCourses(
      [prog("a1", true, "2026-05-01T00:00:00Z")],
      COURSES,
      LESSONS
    );
    expect(out).toHaveLength(1);
    expect(out[0].slug).toBe("alpha");
    expect(out[0].completedCount).toBe(1);
    expect(out[0].totalLessons).toBe(3);
    expect(out[0].resumeLessonSlug).toBe("a-two"); // first incomplete by order
  });

  it("excludes fully-completed courses", () => {
    const out = shapeInProgressCourses(
      [
        prog("b1", true, "2026-05-01T00:00:00Z"),
        prog("b2", true, "2026-05-02T00:00:00Z")
      ],
      COURSES,
      LESSONS
    );
    expect(out).toHaveLength(0); // beta is 2/2 -> done, not "in progress"
  });

  it("excludes courses with progress rows but zero completed lessons", () => {
    // A row exists (e.g. quiz attempt) but completed_at is null -> not started.
    const out = shapeInProgressCourses(
      [prog("a1", false, "2026-05-01T00:00:00Z")],
      COURSES,
      LESSONS
    );
    expect(out).toHaveLength(0);
  });

  it("orders by most-recently-touched first", () => {
    const out = shapeInProgressCourses(
      [
        prog("a1", true, "2026-05-01T00:00:00Z"), // alpha touched earlier
        prog("b1", true, "2026-05-05T00:00:00Z") // beta touched later
      ],
      COURSES,
      LESSONS
    );
    // beta (b1 done, b2 not) is more recent -> first; alpha second.
    expect(out.map((c) => c.slug)).toEqual(["beta", "alpha"]);
  });

  it("rolls recency up using the latest progress row across the course", () => {
    const out = shapeInProgressCourses(
      [
        prog("a1", true, "2026-05-01T00:00:00Z"),
        prog("a2", true, "2026-05-09T00:00:00Z") // newest for alpha
      ],
      COURSES,
      LESSONS
    );
    expect(out[0].lastTouchedAt).toBe("2026-05-09T00:00:00Z");
    expect(out[0].resumeLessonSlug).toBe("a-three"); // a1+a2 done -> resume a3
  });

  it("returns empty when there is no progress", () => {
    expect(shapeInProgressCourses([], COURSES, LESSONS)).toEqual([]);
  });
});
