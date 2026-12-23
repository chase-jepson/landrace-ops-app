/**
 * Training domain types.
 *
 * Mirror the Supabase content schema (Phase 30 migrations 20260424000000+):
 *   courses (slug, title, type, role_slug, ...)
 *   lessons (course_id, slug, title, summary, content_md, key_takeaways, estimated_minutes, order)
 *   quiz_questions (lesson_id, question, options, correct_index, explanation, order)
 */

export type CourseType = "core" | "role" | "standalone";

export interface CurriculumArea {
  area: string;
  lessonSlugs: string[];
}

export interface Course {
  id: string;
  slug: string;
  title: string;
  type: CourseType;
  roleSlug: string | null;
  isPrerequisite: boolean;
  description: string;
  longDescription: string | null;
  outcomes: string[];
  curriculumAreas: CurriculumArea[];
  order: number;
  // #355: false = seeded but held back from the public Academy + stat counts
  // (still shown, badged "coming soon", on the homepage course grid).
  isLive: boolean;
}

export interface CourseWithStats extends Course {
  lessonCount: number;
  totalMinutes: number;
  totalQuestions: number;
}

export interface LessonSummary {
  id: string;
  courseId: string;
  slug: string;
  title: string;
  summary: string;
  estimatedMinutes: number;
  order: number;
  keyTakeaways: string[];
}

export interface Lesson extends LessonSummary {
  contentMd: string;
}

export interface QuizQuestion {
  id: string;
  lessonId: string;
  question: string;
  options: string[];
  order: number;
}

/** One graded answer. The server sends it only after a complete attempt. */
export interface GradedAnswer {
  questionId: string;
  isCorrect: boolean;
  /** Only after a passed attempt. */
  correctIndex?: number;
  /** Only after a passed attempt. */
  explanation?: string | null;
}
