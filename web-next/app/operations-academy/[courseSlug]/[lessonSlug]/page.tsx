import type { Metadata } from "next";
import type { ReactElement } from "react";
import { notFound, redirect } from "next/navigation";
import { getLessonBySlug, listLessonsForCourse } from "@/lib/training/queries";
import { sectionizeLessonMarkdown } from "@/lib/training/sectionize";
import { LessonReader } from "@/components/operations-academy/reader/lesson-reader";
import { createServerClient } from "@/lib/supabase-server";
import { requireCourseAccess } from "@/lib/training/access";
import { CreateAccountScreen } from "@/components/operations-academy/paywall/CreateAccountScreen";
import { emitEventServer } from "@/lib/telemetry-server";
import { isFeatureEnabled } from "@/lib/feature-flags";
import {
  listSectionVideosForLesson,
  getCompletedSectionSlugs
} from "@/lib/training/section-videos-queries";
import { WorkbookRail } from "@/components/operations-academy/workbook/workbook-rail";

export const dynamic = "force-dynamic";

interface LessonPageProps {
  params: Promise<{ courseSlug: string; lessonSlug: string }>;
  searchParams: Promise<{ s?: string }>;
}

export async function generateMetadata({ params }: LessonPageProps): Promise<Metadata> {
  const { courseSlug, lessonSlug } = await params;
  const result = await getLessonBySlug(courseSlug, lessonSlug);
  if (!result) return { title: "Lesson not found" };
  return { title: `${result.lesson.title}, ${result.course.title}` };
}

export default async function LessonPage({ params, searchParams }: LessonPageProps): Promise<ReactElement> {
  const { courseSlug, lessonSlug } = await params;

  // Academy is free: gate only checks for a signed-in account BEFORE fetching
  // the lesson body. Anonymous visitors get the free-account gate; any signed-in
  // account is granted every course.
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  const verdict = await requireCourseAccess(user?.id ?? null, courseSlug);

  // needs_account (#345): anonymous visitor -> free-account gate, which needs
  // the course title + counts to render its summary.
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

    // quiz_questions is keyed by lesson_id (not course_id), so we count via
    // a lesson_id IN (...) subquery. Two cheap reads beats a denormalised
    // course_id column that does not exist in the live schema.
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

    // Returns the user to this exact lesson after signing up (the gate at the
    // action, not an auto-redirect).
    return (
      <CreateAccountScreen
        course={{
          title: course.title,
          lessonCount: lessonCount ?? 0,
          totalQuestions: questionCount,
        }}
        next={`/operations-academy/${courseSlug}/${lessonSlug}`}
      />
    );
  }

  const result = await getLessonBySlug(courseSlug, lessonSlug);
  if (!result) notFound();
  const { course, lesson } = result;

  // 33-10b: lesson_started is emitted on every server render of an
  // accessible lesson. Pairs with lesson_completed (already emitted by
  // markLessonCompleteAction). Required fields per schema.yaml: user_id,
  // lesson_id. emitEventServer no-ops if the user isn't signed in.
  if (user?.id) {
    await emitEventServer({
      event_type: "lesson_started",
      user_id: user.id,
      properties: { lesson_id: lesson.id, course_slug: course.slug },
    });
  }

  // Pull the full lesson list so we can derive prev/next + position.
  const allLessons = await listLessonsForCourse(course.id);
  const orderedLessons = [...allLessons].sort((a, b) => a.order - b.order);
  const idx = orderedLessons.findIndex((l) => l.slug === lesson.slug);
  const prev = idx > 0 ? orderedLessons[idx - 1] : null;
  const next = idx >= 0 && idx < orderedLessons.length - 1 ? orderedLessons[idx + 1] : null;

  // Strip a leading H1 if the author left one in by accident, the page
  // already renders the lesson title in its own header.
  const body = lesson.contentMd.replace(/^\s*#\s+[^\n]*\n/, "");
  const sections = sectionizeLessonMarkdown(body).filter((s) => s.heading !== null);

  // Training-videos integration: fetch videos and per-user completions when
  // the feature flag is on. Falls back to prose rendering for any lesson
  // without a complete set of section videos.
  const videosEnabled = await isFeatureEnabled("training_videos_enabled");
  const videos = videosEnabled ? await listSectionVideosForLesson(lesson.slug) : [];
  const hasFullCoverage = videos.length > 0 && videos.length === sections.length;
  const completedSlugs = hasFullCoverage
    ? await getCompletedSectionSlugs(lesson.slug)
    : new Set<string>();

  // Server-side frontier gate: a signed-in user requesting a section past
  // their frontier (lowest non-completed section index) is redirected to
  // their actual frontier. Anonymous users are not gated. Once the lesson
  // is fully complete the gate is lifted entirely so the user can rewatch.
  const lessonFullyComplete =
    hasFullCoverage && sections.every((s) => completedSlugs.has(s.slug));

  if (hasFullCoverage && user && !lessonFullyComplete) {
    const { s } = await searchParams;
    const requestedIndex = parseInt(s ?? "1", 10);
    if (Number.isFinite(requestedIndex) && requestedIndex > 1) {
      const sortedByIndex = [...sections].sort((a, b) => a.index - b.index);
      let frontier = sortedByIndex[0]?.index ?? 1;
      for (const sec of sortedByIndex) {
        if (!completedSlugs.has(sec.slug)) {
          frontier = sec.index;
          break;
        }
        frontier = sec.index;
      }
      if (requestedIndex > frontier) {
        const target = frontier <= 1 ? "" : `?s=${frontier}`;
        redirect(`/operations-academy/${courseSlug}/${lessonSlug}${target}`);
      }
    }
  }

  return (
    <LessonReader
      courseSlug={course.slug}
      courseTitle={course.title}
      lessonId={lesson.id}
      lessonSlug={lesson.slug}
      lessonTitle={lesson.title}
      lessonOrder={lesson.order}
      totalLessons={orderedLessons.length}
      estimatedMinutes={lesson.estimatedMinutes}
      summary={lesson.summary}
      keyTakeaways={lesson.keyTakeaways ?? []}
      sections={sections}
      prevLesson={prev ? { slug: prev.slug, title: prev.title } : null}
      nextLesson={next ? { slug: next.slug, title: next.title } : null}
      videos={hasFullCoverage ? videos : null}
      completedSectionSlugs={completedSlugs}
      rightRail={<WorkbookRail lessonId={lesson.id} courseSlug={course.slug} />}
    />
  );
}
