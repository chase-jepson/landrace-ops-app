import type { Metadata } from "next";
import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import {
  getLessonBySlug,
  getQuizQuestionsForLesson,
  listLessonsForCourse
} from "@/lib/training/queries";
import { defaultSessionSeed, sampleQuestions } from "@/lib/training/quiz-sample";
import { SectionQuizClient } from "@/components/operations-academy/quiz/section-quiz-client";
import { createServerClient } from "@/lib/supabase-server";
import { requireCourseAccess } from "@/lib/training/access";
import { CreateAccountScreen } from "@/components/operations-academy/paywall/CreateAccountScreen";

export const dynamic = "force-dynamic";

interface SectionQuizPageProps {
  params: Promise<{ courseSlug: string; lessonSlug: string }>;
  searchParams: Promise<{ seed?: string }>;
}

const QUESTIONS_PER_CHECK = 5;

export async function generateMetadata({
  params
}: SectionQuizPageProps): Promise<Metadata> {
  const { courseSlug, lessonSlug } = await params;
  const result = await getLessonBySlug(courseSlug, lessonSlug);
  if (!result) return { title: "Section quiz, not found" };
  return {
    title: `Section quiz, ${result.lesson.title} · ${result.course.title}`
  };
}

export default async function SectionQuizPage({
  params,
  searchParams
}: SectionQuizPageProps): Promise<ReactElement> {
  const { courseSlug, lessonSlug } = await params;
  const sp = await searchParams;

  // Academy is free: gate only checks for a signed-in account before sampling
  // questions or fetching the lesson body. Anonymous visitors get the
  // free-account gate; any signed-in account is granted.
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  const verdict = await requireCourseAccess(user?.id ?? null, courseSlug);

  if (verdict === "needs_account") {
    const { data: course } = await supabase
      .from("courses")
      .select("id, title")
      .eq("slug", courseSlug)
      .maybeSingle();
    if (!course) notFound();

    const { count: lessonCount } = await supabase
      .from("lessons")
      .select("id", { count: "exact", head: true })
      .eq("course_id", course.id);

    const { data: lessonIds } = await supabase
      .from("lessons")
      .select("id")
      .eq("course_id", course.id);
    const ids = (lessonIds ?? []).map((l: { id: string }) => l.id);
    let questionCount = 0;
    if (ids.length > 0) {
      const { count } = await supabase
        .from("quiz_questions")
        .select("id", { count: "exact", head: true })
        .in("lesson_id", ids);
      questionCount = count ?? 0;
    }

    // Anonymous (#345): free-account gate, returns to this section quiz.
    return (
      <CreateAccountScreen
        course={{
          title: course.title,
          lessonCount: lessonCount ?? 0,
          totalQuestions: questionCount,
        }}
        next={`/operations-academy/${courseSlug}/${lessonSlug}/section-quiz`}
      />
    );
  }

  const result = await getLessonBySlug(courseSlug, lessonSlug);
  if (!result) notFound();
  const { course, lesson } = result;

  // Resolve the per-session seed. When the URL carries one, use it verbatim
  // so refresh + share keeps the same 5 questions. Otherwise mint one
  // bucketed to the current minute (stable across quick refreshes).
  const seed = parseSeed(sp.seed) ?? defaultSessionSeed();

  const [pool, allLessons] = await Promise.all([
    getQuizQuestionsForLesson(lesson.id),
    listLessonsForCourse(course.id)
  ]);

  const questions = sampleQuestions(pool, QUESTIONS_PER_CHECK, seed);

  // Derive next lesson for the result-screen CTA.
  const ordered = [...allLessons].sort((a, b) => a.order - b.order);
  const idx = ordered.findIndex((l) => l.slug === lesson.slug);
  const next =
    idx >= 0 && idx < ordered.length - 1 ? ordered[idx + 1] : null;

  return (
    <SectionQuizClient
      courseSlug={course.slug}
      courseId={course.id}
      courseTitle={course.title}
      lessonId={lesson.id}
      lessonSlug={lesson.slug}
      lessonTitle={lesson.title}
      questions={questions}
      nextLesson={next ? { slug: next.slug, title: next.title } : null}
    />
  );
}

function parseSeed(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : null;
}
