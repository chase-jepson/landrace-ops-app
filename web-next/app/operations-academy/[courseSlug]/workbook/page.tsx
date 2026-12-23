import type { Metadata } from "next";
import type { ReactElement } from "react";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, BookOpen } from "lucide-react";
import { createServerClient } from "@/lib/supabase-server";
import { getCourseBySlug, listLessonsForCourse } from "@/lib/training/queries";
import { requireCourseAccess } from "@/lib/training/access";
import {
  listWorkbookPromptsForCourse,
  getWorkbookResponsesForPrompts,
  type WorkbookPrompt,
  type WorkbookResponseValue
} from "@/lib/training/workbook-queries";

export const dynamic = "force-dynamic";

interface WorkbookPageProps {
  params: Promise<{ courseSlug: string }>;
}

export async function generateMetadata({ params }: WorkbookPageProps): Promise<Metadata> {
  const { courseSlug } = await params;
  const course = await getCourseBySlug(courseSlug);
  return { title: course ? `${course.title} workbook` : "Workbook" };
}

export default async function WorkbookPage({ params }: WorkbookPageProps): Promise<ReactElement> {
  const { courseSlug } = await params;
  const course = await getCourseBySlug(courseSlug);
  if (!course) notFound();

  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/signin?redirect=${encodeURIComponent(`/operations-academy/${courseSlug}/workbook`)}`);
  }

  const verdict = await requireCourseAccess(user.id, courseSlug);
  if (verdict === "paywall") {
    redirect(`/operations-academy/${courseSlug}`);
  }

  const [lessons, { promptsByLessonId, totalCount }] = await Promise.all([
    listLessonsForCourse(course.id),
    listWorkbookPromptsForCourse(course.id)
  ]);

  if (totalCount === 0) {
    return (
      <div className="-my-4 flex flex-col gap-6 pb-16">
        <BackLink courseSlug={courseSlug} courseTitle={course.title} />
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-text-primary">
          Workbook
        </h1>
        <p className="text-sm text-text-secondary">
          This course doesn&apos;t have a workbook yet. Check back soon.
        </p>
      </div>
    );
  }

  const allPromptIds = lessons.flatMap((l) => (promptsByLessonId.get(l.id) ?? []).map((p) => p.id));
  const responses = await getWorkbookResponsesForPrompts(allPromptIds);
  const answeredCount = allPromptIds.filter((id) => isAnswered(responses.get(id)?.response)).length;

  const orderedLessons = [...lessons].sort((a, b) => a.order - b.order);

  return (
    <div className="-my-4 flex flex-col gap-8 pb-16">
      <BackLink courseSlug={courseSlug} courseTitle={course.title} />

      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-mint" aria-hidden />
          <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
            {course.title} workbook
          </span>
        </div>
        <h1 className="text-[2rem] font-semibold leading-[1.1] tracking-[-0.02em] text-text-primary md:text-[2.5rem]">
          Your workbook
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-text-secondary">
          Your saved answers across every lesson. Answers autosave as you fill them in on each lesson page.
        </p>
        <p className="text-xs text-text-muted tabular-nums">
          {answeredCount} of {totalCount} prompts answered
        </p>
      </header>

      <ol className="flex flex-col gap-8">
        {orderedLessons
          .filter((l) => (promptsByLessonId.get(l.id) ?? []).length > 0)
          .map((lesson) => {
            const prompts = promptsByLessonId.get(lesson.id) ?? [];
            return (
              <li
                key={lesson.id}
                className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
              >
                <header className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-text-muted">
                    Lesson {lesson.order.toString().padStart(2, "0")}
                  </span>
                  <Link
                    href={`/operations-academy/${courseSlug}/${lesson.slug}`}
                    className="text-lg font-semibold leading-snug text-text-primary hover:text-mint"
                  >
                    {lesson.title}
                  </Link>
                </header>
                <ol className="flex flex-col gap-4">
                  {prompts.map((prompt) => (
                    <PromptAnswer
                      key={prompt.id}
                      prompt={prompt}
                      response={responses.get(prompt.id)?.response}
                    />
                  ))}
                </ol>
              </li>
            );
          })}
      </ol>
    </div>
  );
}

function BackLink({
  courseSlug,
  courseTitle
}: {
  courseSlug: string;
  courseTitle: string;
}): ReactElement {
  return (
    <Link
      href={`/operations-academy/${courseSlug}`}
      className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-mint"
    >
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
      Back to {courseTitle}
    </Link>
  );
}

function PromptAnswer({
  prompt,
  response
}: {
  prompt: WorkbookPrompt;
  response: WorkbookResponseValue | undefined;
}): ReactElement {
  return (
    <li className="flex flex-col gap-1.5 border-l-2 border-border pl-4">
      <p className="text-sm font-medium leading-snug text-text-primary">{prompt.promptMd}</p>
      <AnswerDisplay prompt={prompt} response={response} />
    </li>
  );
}

function AnswerDisplay({
  prompt,
  response
}: {
  prompt: WorkbookPrompt;
  response: WorkbookResponseValue | undefined;
}): ReactElement {
  if (!response || !isAnswered(response)) {
    return <p className="text-sm italic text-text-muted">Not answered yet</p>;
  }
  if (response.kind === "text") {
    return (
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-text-secondary">
        {response.value}
      </p>
    );
  }
  if (response.kind === "multi") {
    return (
      <ul className="flex flex-col gap-1 text-sm text-text-secondary">
        {response.value.map((v) => (
          <li key={v} className="before:mr-2 before:text-mint before:content-['•']">
            {v}
          </li>
        ))}
      </ul>
    );
  }
  if (response.kind === "scale") {
    return (
      <p className="text-sm tabular-nums text-text-secondary">
        {response.value} / 5
        {prompt.helperMd ? <span className="ml-2 text-text-muted">({prompt.helperMd})</span> : null}
      </p>
    );
  }
  return <p className="text-sm italic text-text-muted">Unsupported response</p>;
}

function isAnswered(value: WorkbookResponseValue | undefined): boolean {
  if (!value) return false;
  if (value.kind === "text") return value.value.trim().length > 0;
  if (value.kind === "multi") return value.value.length > 0;
  if (value.kind === "scale") return value.value >= 1;
  return false;
}
