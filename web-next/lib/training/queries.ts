import { createServerClient } from "@/lib/supabase-server";
import type {
  Course,
  CourseWithStats,
  Lesson,
  LessonSummary,
  QuizQuestion
} from "./types";

const COURSE_COLUMNS =
  "id, slug, title, type, role_slug, is_prerequisite, description, long_description, outcomes, curriculum_areas, order, is_live";

const LESSON_LIST_COLUMNS =
  "id, course_id, slug, title, summary, estimated_minutes, order, key_takeaways";

interface CurriculumAreaRow {
  area: string;
  lesson_slugs: string[];
}

interface CourseRow {
  id: string;
  slug: string;
  title: string;
  type: string;
  role_slug: string | null;
  is_prerequisite: boolean;
  description: string;
  long_description: string | null;
  outcomes: string[] | null;
  curriculum_areas: CurriculumAreaRow[] | null;
  order: number;
  is_live: boolean;
}

interface LessonListRow {
  id: string;
  course_id: string;
  slug: string;
  title: string;
  summary: string;
  estimated_minutes: number;
  order: number;
  key_takeaways: string[];
}

interface LessonRow extends LessonListRow {
  content_md: string;
}

interface QuizRow {
  id: string;
  lesson_id: string;
  question: string;
  options: string[];
  order: number;
}

function toCourse(row: CourseRow): Course {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    type: row.type as Course["type"],
    roleSlug: row.role_slug,
    isPrerequisite: row.is_prerequisite,
    description: row.description,
    longDescription: row.long_description,
    outcomes: row.outcomes ?? [],
    curriculumAreas: (row.curriculum_areas ?? []).map((a) => ({
      area: a.area,
      lessonSlugs: a.lesson_slugs ?? []
    })),
    order: row.order,
    // Default true so any course predating the column (or a row read without
    // the field) is treated as live, never silently hidden.
    isLive: row.is_live ?? true
  };
}

function toLessonSummary(row: LessonListRow): LessonSummary {
  return {
    id: row.id,
    courseId: row.course_id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    estimatedMinutes: row.estimated_minutes,
    order: row.order,
    keyTakeaways: row.key_takeaways ?? []
  };
}

function toLesson(row: LessonRow): Lesson {
  return { ...toLessonSummary(row), contentMd: row.content_md };
}

function toQuizQuestion(row: QuizRow): QuizQuestion {
  return {
    id: row.id,
    lessonId: row.lesson_id,
    question: row.question,
    options: row.options,
    order: row.order
  };
}

/**
 * List every course with derived stats (lesson count, total minutes,
 * question count). One round-trip + a join through lessons + quiz_questions.
 */
export async function listCoursesWithStats(): Promise<CourseWithStats[]> {
  const supabase = await createServerClient();

  const [{ data: courses, error: courseErr }, { data: lessons, error: lessonErr }, { data: questions, error: questionErr }] =
    await Promise.all([
      // Hide internal `__e2e__` (and any future `__*` reserved-prefix)
      // fixture courses from user-facing listings. Direct slug lookups via
      // `getCourseBySlug` / `getLessonBySlug` still resolve so Playwright
      // tests can navigate into the course.
      // #355: coming-soon courses (is_live=false) are seeded but must stay out
      // of the public Academy listing + the hero stat counts until they ship.
      supabase.from("courses").select(COURSE_COLUMNS).not("slug", "like", "\\_\\_%").eq("is_live", true).order("order"),
      supabase.from("lessons").select("id, course_id, estimated_minutes"),
      // Default Supabase row cap is 1000; quiz_questions can have more, so
      // request a 10000-row range explicitly. Otherwise per-course counts
      // get silently truncated and the hero header stat undercounts.
      supabase.from("quiz_questions").select("lesson_id").range(0, 9999)
    ]);

  if (courseErr) throw courseErr;
  if (lessonErr) throw lessonErr;
  if (questionErr) throw questionErr;

  const minutesByCourse = new Map<string, number>();
  const lessonCountByCourse = new Map<string, number>();
  const lessonToCourse = new Map<string, string>();
  for (const l of (lessons ?? []) as { id: string; course_id: string; estimated_minutes: number }[]) {
    lessonToCourse.set(l.id, l.course_id);
    minutesByCourse.set(l.course_id, (minutesByCourse.get(l.course_id) ?? 0) + (l.estimated_minutes ?? 0));
    lessonCountByCourse.set(l.course_id, (lessonCountByCourse.get(l.course_id) ?? 0) + 1);
  }

  const questionsByCourse = new Map<string, number>();
  for (const q of (questions ?? []) as { lesson_id: string }[]) {
    const courseId = lessonToCourse.get(q.lesson_id);
    if (courseId) {
      questionsByCourse.set(courseId, (questionsByCourse.get(courseId) ?? 0) + 1);
    }
  }

  return ((courses ?? []) as CourseRow[]).map((row) => {
    const c = toCourse(row);
    return {
      ...c,
      lessonCount: lessonCountByCourse.get(c.id) ?? 0,
      totalMinutes: minutesByCourse.get(c.id) ?? 0,
      totalQuestions: questionsByCourse.get(c.id) ?? 0
    };
  });
}

export async function getCourseBySlug(slug: string): Promise<CourseWithStats | null> {
  const supabase = await createServerClient();
  const { data: course, error } = await supabase
    .from("courses")
    .select(COURSE_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  if (!course) return null;

  const c = toCourse(course as CourseRow);
  // Resolve lesson ids first so the silent-failure mode (RLS or network)
  // surfaces as a console.error instead of an empty IN clause that masks
  // a real query failure as "course has 0 questions" (ECC silent-failure M-3).
  const lessonIdsResult = await supabase
    .from("lessons")
    .select("id")
    .eq("course_id", c.id);
  if (lessonIdsResult.error) {
    console.error(
      "[getCourseBySlug] inner lesson-ids query failed",
      { courseId: c.id, error: lessonIdsResult.error.message }
    );
  }
  const lessonIds = (lessonIdsResult.data ?? []).map(
    (l: { id: string }) => l.id
  );

  const [lessonsResult, questionsResult] = await Promise.all([
    supabase.from("lessons").select("id, estimated_minutes").eq("course_id", c.id),
    supabase.from("quiz_questions").select("id, lesson_id").in("lesson_id", lessonIds)
  ]);
  if (lessonsResult.error) {
    console.error(
      "[getCourseBySlug] lessons query failed",
      { courseId: c.id, error: lessonsResult.error.message }
    );
  }
  if (questionsResult.error) {
    console.error(
      "[getCourseBySlug] quiz_questions query failed",
      { courseId: c.id, error: questionsResult.error.message }
    );
  }
  const lessons = lessonsResult.data;
  const questions = questionsResult.data;

  const totalMinutes = (lessons ?? []).reduce((sum: number, l: { estimated_minutes: number }) => sum + (l.estimated_minutes ?? 0), 0);
  return {
    ...c,
    lessonCount: lessons?.length ?? 0,
    totalMinutes,
    totalQuestions: questions?.length ?? 0
  };
}

export async function listLessonsForCourse(courseId: string): Promise<LessonSummary[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lessons")
    .select(LESSON_LIST_COLUMNS)
    .eq("course_id", courseId)
    .order("order");
  if (error) throw error;
  return ((data ?? []) as LessonListRow[]).map(toLessonSummary);
}

export async function getLessonBySlug(
  courseSlug: string,
  lessonSlug: string
): Promise<{ course: Course; lesson: Lesson } | null> {
  const supabase = await createServerClient();
  const { data: course, error: courseErr } = await supabase
    .from("courses")
    .select(COURSE_COLUMNS)
    .eq("slug", courseSlug)
    .maybeSingle();
  if (courseErr) throw courseErr;
  if (!course) return null;

  const c = toCourse(course as CourseRow);

  const { data: lesson, error: lessonErr } = await supabase
    .from("lessons")
    .select(`${LESSON_LIST_COLUMNS}, content_md`)
    .eq("course_id", c.id)
    .eq("slug", lessonSlug)
    .maybeSingle();
  if (lessonErr) throw lessonErr;
  if (!lesson) return null;

  return { course: c, lesson: toLesson(lesson as LessonRow) };
}

/**
 * Return the set of lesson IDs the signed-in user has completed for a
 * given course. Returns an empty set for anonymous users (so callers
 * can render the syllabus without conditional branches).
 */
export async function getCompletedLessonIds(courseId: string): Promise<Set<string>> {
  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return new Set();

  const { data: lessons } = await supabase
    .from("lessons")
    .select("id")
    .eq("course_id", courseId);
  const lessonIds = (lessons ?? []).map((l: { id: string }) => l.id);
  if (lessonIds.length === 0) return new Set();

  const { data: progress } = await supabase
    .from("user_progress")
    .select("lesson_id, completed_at")
    .eq("user_id", user.id)
    .in("lesson_id", lessonIds)
    .not("completed_at", "is", null);
  return new Set((progress ?? []).map((p: { lesson_id: string }) => p.lesson_id));
}

export interface InProgressCourse {
  slug: string;
  title: string;
  completedCount: number;
  totalLessons: number;
  // First lesson (by order) the user has NOT completed - the resume target.
  resumeLessonSlug: string;
  // Most recent user_progress.updated_at across this course, for ordering.
  lastTouchedAt: string;
}

/**
 * Courses the signed-in user has STARTED but not finished (#346): >= 1
 * completed lesson and < 100%. Each carries progress counts + the resume
 * lesson (first incomplete by order, mirroring the course detail page), and a
 * recency timestamp so the caller can show the most-recently-touched course
 * first ("continue where you left off"). Empty for anonymous users or users
 * with no progress.
 *
 * "Completed" uses `completed_at` (lesson completion), the same signal as
 * getCompletedLessonIds / the resume CTA - NOT `passed` (quiz pass), which a
 * completed lesson may lack. Self-scoped via createServerClient (RLS).
 */
export async function getInProgressCourses(): Promise<InProgressCourse[]> {
  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return [];

  // 1. The user's progress rows. No progress -> nothing started.
  const { data: progressRows } = await supabase
    .from("user_progress")
    .select("lesson_id, completed_at, updated_at")
    .eq("user_id", user.id);
  if (!progressRows || progressRows.length === 0) return [];

  const touchedLessonIds = progressRows.map((p: { lesson_id: string }) => p.lesson_id);

  // 2. Resolve those lessons to their courses, then load every lesson for
  //    those courses (we need full lesson lists to compute totals + the first
  //    incomplete lesson, not just the touched ones).
  const { data: touchedLessons } = await supabase
    .from("lessons")
    .select("id, course_id")
    .in("id", touchedLessonIds);
  const courseIds = [
    ...new Set((touchedLessons ?? []).map((l: { course_id: string }) => l.course_id))
  ];
  if (courseIds.length === 0) return [];

  const [{ data: courseRows }, { data: lessonRows }] = await Promise.all([
    supabase.from("courses").select("id, slug, title").in("id", courseIds),
    supabase.from("lessons").select("id, course_id, slug, order").in("course_id", courseIds)
  ]);

  return shapeInProgressCourses(
    progressRows as ProgressRow[],
    (courseRows ?? []) as CourseMetaRow[],
    (lessonRows ?? []) as LessonRowForProgress[]
  );
}

// Row shapes for the pure shaping helper below (exported for tests).
export interface ProgressRow {
  lesson_id: string;
  completed_at: string | null;
  updated_at: string;
}
export interface CourseMetaRow {
  id: string;
  slug: string;
  title: string;
}
export interface LessonRowForProgress {
  id: string;
  course_id: string;
  slug: string;
  order: number;
}

/**
 * Pure shaping for getInProgressCourses (exported for testing): given the
 * user's progress rows + the courses/lessons they touched, produce the
 * started-but-unfinished course list, resume targets, and recency order. No
 * I/O. Keeps only `0 < completed < total`, sorted most-recent first.
 */
export function shapeInProgressCourses(
  progressRows: ProgressRow[],
  courseRows: CourseMetaRow[],
  lessonRows: LessonRowForProgress[]
): InProgressCourse[] {
  const completedLessonIds = new Set(
    progressRows.filter((p) => p.completed_at !== null).map((p) => p.lesson_id)
  );

  const courseMeta = new Map<string, { slug: string; title: string }>();
  for (const c of courseRows) courseMeta.set(c.id, { slug: c.slug, title: c.title });

  const lessonsByCourse = new Map<string, Array<{ id: string; slug: string; order: number }>>();
  const courseByLesson = new Map<string, string>();
  for (const l of lessonRows) {
    const arr = lessonsByCourse.get(l.course_id) ?? [];
    arr.push({ id: l.id, slug: l.slug, order: l.order });
    lessonsByCourse.set(l.course_id, arr);
    courseByLesson.set(l.id, l.course_id);
  }

  // Roll progress recency up to the course.
  const lastTouchedByCourse = new Map<string, string>();
  for (const p of progressRows) {
    const cid = courseByLesson.get(p.lesson_id);
    if (!cid) continue;
    const prev = lastTouchedByCourse.get(cid);
    if (!prev || p.updated_at > prev) lastTouchedByCourse.set(cid, p.updated_at);
  }

  const result: InProgressCourse[] = [];
  for (const [cid, meta] of courseMeta) {
    const lessons = (lessonsByCourse.get(cid) ?? []).slice().sort((a, b) => a.order - b.order);
    if (lessons.length === 0) continue;

    const completedCount = lessons.filter((l) => completedLessonIds.has(l.id)).length;
    if (completedCount === 0 || completedCount >= lessons.length) continue; // started, not done

    const resume = lessons.find((l) => !completedLessonIds.has(l.id)) ?? lessons[0];
    result.push({
      slug: meta.slug,
      title: meta.title,
      completedCount,
      totalLessons: lessons.length,
      resumeLessonSlug: resume.slug,
      lastTouchedAt: lastTouchedByCourse.get(cid) ?? ""
    });
  }

  result.sort((a, b) => (a.lastTouchedAt < b.lastTouchedAt ? 1 : -1));
  return result;
}

export async function getQuizQuestionsForLesson(lessonId: string): Promise<QuizQuestion[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("quiz_questions")
    .select("id, lesson_id, question, options, order")
    .eq("lesson_id", lessonId)
    .is("retired_at", null)
    .order("order");
  if (error) throw error;
  return ((data ?? []) as QuizRow[]).map(toQuizQuestion);
}
