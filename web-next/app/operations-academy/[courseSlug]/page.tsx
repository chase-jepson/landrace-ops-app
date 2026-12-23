import type { Metadata } from "next";
import type { ReactElement } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import {
  getCompletedLessonIds,
  getCourseBySlug,
  listLessonsForCourse
} from "@/lib/training/queries";
import { CurriculumSyllabus } from "@/components/operations-academy/catalog/curriculum-syllabus";

export const dynamic = "force-dynamic";

interface CoursePageProps {
  params: Promise<{ courseSlug: string }>;
}

const ROLE_LABELS: Record<string, string> = {
  "front-of-house": "Front of House",
  "back-of-house": "Back of House",
  buyer: "Buyer",
  manager: "Manager",
  "operations-leader": "Operations Leader"
};

function eyebrow(type: string, roleSlug: string | null): string {
  if (type === "core") return "Core • Required prerequisite";
  if (type === "role" && roleSlug) {
    return `Role track • ${ROLE_LABELS[roleSlug] ?? roleSlug}`;
  }
  return "Elective";
}

export async function generateMetadata({ params }: CoursePageProps): Promise<Metadata> {
  const { courseSlug } = await params;
  const course = await getCourseBySlug(courseSlug);
  if (!course) return { title: "Course not found" };
  return { title: `${course.title} · Operations Academy` };
}

export default async function CoursePage({ params }: CoursePageProps): Promise<ReactElement> {
  const { courseSlug } = await params;
  const course = await getCourseBySlug(courseSlug);
  if (!course) notFound();
  const [lessons, completedLessonIds] = await Promise.all([
    listLessonsForCourse(course.id),
    getCompletedLessonIds(course.id)
  ]);

  const totalHours = (course.totalMinutes / 60).toFixed(1);
  const firstLesson = lessons[0];
  // Resume affordance: jump to the first lesson that is not yet complete.
  const resumeLesson =
    lessons.find((l) => !completedLessonIds.has(l.id)) ?? firstLesson;
  const completedCount = completedLessonIds.size;
  const hasProgress = completedCount > 0 && completedCount < lessons.length;
  const isCourseDone = completedCount > 0 && completedCount === lessons.length;

  return (
    <div className="-my-4 flex flex-col gap-12 pb-16">
      <div>
        <Link href="/operations-academy" className="text-sm text-mint hover:underline">
          &larr; Operations Academy
        </Link>
      </div>

      {/* Cover area, premium editorial header */}
      <header className="relative overflow-hidden rounded-[var(--radius-card)] border border-border bg-bg-elevated">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-32 -top-32 h-80 w-80 rounded-full bg-mint/15 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -left-20 -bottom-20 h-64 w-64 rounded-full bg-mint/5 blur-3xl"
        />
        <div className="relative flex flex-col gap-8 px-8 py-10 md:flex-row md:items-start md:justify-between md:px-12 md:py-14">
          <div className="flex max-w-3xl flex-col gap-4">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
              {eyebrow(course.type, course.roleSlug)}
            </p>
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-text-primary md:text-5xl">
              {course.title}
            </h1>
            {course.longDescription && (
              <p className="text-base leading-relaxed text-text-secondary md:text-lg">
                {course.longDescription}
              </p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-text-muted">
              <span className="tabular-nums">
                <span className="font-semibold text-text-primary">{course.lessonCount}</span> lessons
              </span>
              <span aria-hidden>•</span>
              <span className="tabular-nums">
                <span className="font-semibold text-text-primary">{totalHours}</span> hours
              </span>
              <span aria-hidden>•</span>
              <span className="tabular-nums">
                <span className="font-semibold text-text-primary">{course.totalQuestions}</span> section quizzes
              </span>
              <span aria-hidden>•</span>
              <span className="tabular-nums">
                <span className="font-semibold text-text-primary">{course.curriculumAreas.length || 1}</span> chapters
              </span>
            </div>
          </div>
          {resumeLesson && (
            <div className="flex shrink-0 flex-col gap-2 md:items-end">
              <Link
                href={`/operations-academy/${course.slug}/${resumeLesson.slug}`}
                className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 py-2.5 text-sm font-medium text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
              >
                {isCourseDone ? "Review course" : hasProgress ? "Resume course" : "Begin course"}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <span className="text-xs text-text-muted tabular-nums">
                {hasProgress
                  ? `${completedCount} of ${lessons.length} lessons complete`
                  : isCourseDone
                    ? "Course complete"
                    : "Free during early access"}
              </span>
            </div>
          )}
        </div>
      </header>

      {/* What you'll learn */}
      {course.outcomes.length > 0 && (
        <section className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
              What you&apos;ll master
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-text-primary md:text-3xl">
              Outcomes you can defend.
            </h2>
          </div>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {course.outcomes.map((outcome, idx) => (
              <li
                key={idx}
                className="flex items-start gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4"
              >
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-mint" aria-hidden />
                <span className="text-sm leading-relaxed text-text-primary">
                  {outcome}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Syllabus */}
      <section className="flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
            Curriculum
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-text-primary md:text-3xl">
            The full syllabus.
          </h2>
          <p className="max-w-2xl text-sm leading-relaxed text-text-secondary">
            Every lesson, in the order we recommend you take them. Click any
            lesson to begin. Your progress saves automatically.
          </p>
        </div>
        <CurriculumSyllabus
          courseSlug={course.slug}
          curriculumAreas={course.curriculumAreas}
          lessons={lessons}
          completedLessonIds={completedLessonIds}
        />
      </section>

      {/* Bottom CTA */}
      {resumeLesson && (
        <section className="flex flex-col items-center gap-4 rounded-[var(--radius-card)] border border-mint/30 bg-bg-elevated p-8 text-center md:p-10">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
            {isCourseDone ? "Course complete" : hasProgress ? "Pick up where you left off" : "Ready when you are"}
          </p>
          <h2 className="max-w-xl text-2xl font-semibold tracking-tight text-text-primary md:text-3xl">
            {isCourseDone
              ? `You've finished ${course.title}.`
              : hasProgress
                ? `${completedCount} of ${lessons.length} lessons done.`
                : `${course.title} starts with one lesson.`}
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-text-secondary">
            {isCourseDone
              ? "Revisit any lesson or take the section quizzes again."
              : `${resumeLesson.title}, ${resumeLesson.estimatedMinutes} minutes. Pick it up here whenever you have time.`}
          </p>
          <Link
            href={`/operations-academy/${course.slug}/${resumeLesson.slug}`}
            className="mt-2 inline-flex items-center gap-2 rounded-[var(--radius-pill)] bg-mint px-6 py-3 text-sm font-medium text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
          >
            {isCourseDone ? "Review course" : hasProgress ? "Resume course" : "Start lesson 1"}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </section>
      )}
    </div>
  );
}
