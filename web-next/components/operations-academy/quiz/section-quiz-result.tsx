"use client";

import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, Check, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { GradedAnswer, QuizQuestion } from "@/lib/training/types";
import { CourseFeedback } from "./course-feedback";

export interface AnsweredQuestion extends GradedAnswer {
  question: QuizQuestion;
  chosenIndex: number;
}

interface SectionQuizResultProps {
  courseSlug: string;
  courseId: string;
  courseTitle: string;
  lessonSlug: string;
  lessonTitle: string;
  answers: AnsweredQuestion[];
  nextLesson: { slug: string; title: string } | null;
}

/**
 * Section quiz final screen. Shows the score, a per-question review
 * with the user's pick (and, after a passed attempt, the correct answer +
 * explanation), and the two
 * forward CTAs ("Review the lesson" + "Continue to next lesson").
 *
 * Score thresholds match common LMS practice:
 *   - 4-5 correct: Mastered (mint accent, no remediation prompt)
 *   - 3 correct  : Solid (gentle "review the lesson" nudge)
 *   - 0-2 correct: Needs review (red accent, surfaces the lesson link first)
 */
export function SectionQuizResult({
  courseSlug,
  courseId,
  courseTitle,
  lessonSlug,
  lessonTitle,
  answers,
  nextLesson
}: SectionQuizResultProps): ReactElement {
  const total = answers.length;
  const correct = answers.filter((a) => a.isCorrect).length;
  const pct = Math.round((correct / Math.max(1, total)) * 100);
  const tier = scoreTier(correct, total);
  const hidesAnswers = answers.some((a) => a.correctIndex === undefined);

  return (
    <div className="-my-4 flex flex-col gap-10 pb-16">
      {/* Result header */}
      <header className="flex flex-col gap-4 pt-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Section quiz, results
        </p>
        <h1 className="text-3xl font-semibold leading-[1.08] tracking-[-0.025em] text-text-primary md:text-[2.75rem]">
          {lessonTitle}
        </h1>

        <div
          className={cn(
            "flex flex-col gap-3 rounded-[var(--radius-card)] border p-6 md:flex-row md:items-center md:justify-between md:p-8",
            tier.bandClass
          )}
        >
          <div className="flex flex-col gap-1">
            <p
              className={cn(
                "text-[11px] font-medium uppercase tracking-[0.18em]",
                tier.labelClass
              )}
            >
              {tier.label}
            </p>
            <p className="text-3xl font-semibold tracking-tight text-text-primary md:text-4xl">
              {correct} of {total} correct
              <span className="ml-2 text-base font-normal text-text-secondary tabular-nums md:text-lg">
                ({pct}%)
              </span>
            </p>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-text-secondary md:text-base">
            {tier.copy}
          </p>
        </div>
      </header>

      {/* Per-question review */}
      <section className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
            Review
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-text-primary md:text-3xl">
            Every answer, in order.
          </h2>
          {hidesAnswers && (
            <p className="text-sm leading-relaxed text-text-secondary">
              The correct answers appear after you pass with at least 80%.
            </p>
          )}
        </div>
        <ol className="flex flex-col gap-4">
          {answers.map((a, i) => (
            <ReviewItem key={i} index={i} answered={a} />
          ))}
        </ol>
      </section>

      {/* Forward CTAs */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Link
          href={`/operations-academy/${courseSlug}/${lessonSlug}`}
          className="group flex items-center justify-between gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-5 transition hover:border-border-active hover:shadow-[var(--shadow-hover)]"
        >
          <div className="flex flex-col gap-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-text-muted">
              <BookOpen className="h-3 w-3" aria-hidden />
              Recap
            </span>
            <span className="text-sm font-medium text-text-primary group-hover:text-mint">
              Review the lesson
            </span>
          </div>
          <ArrowRight
            className="h-5 w-5 text-text-muted transition group-hover:text-mint group-hover:translate-x-1"
            aria-hidden
          />
        </Link>

        {nextLesson ? (
          <Link
            href={`/operations-academy/${courseSlug}/${nextLesson.slug}`}
            className="group flex items-center justify-between gap-4 rounded-[var(--radius-card)] border border-mint/30 bg-bg-elevated p-5 transition hover:border-mint/60 hover:shadow-[var(--shadow-hover)]"
          >
            <div className="flex flex-col gap-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-mint">
                Next lesson
              </span>
              <span className="text-sm font-medium text-text-primary group-hover:text-mint">
                {nextLesson.title}
              </span>
            </div>
            <ArrowRight
              className="h-5 w-5 text-mint transition group-hover:translate-x-1"
              aria-hidden
            />
          </Link>
        ) : (
          <Link
            href={`/operations-academy/${courseSlug}`}
            className="group flex items-center justify-between gap-4 rounded-[var(--radius-card)] border border-mint/30 bg-bg-elevated p-5 transition hover:border-mint/60 hover:shadow-[var(--shadow-hover)]"
          >
            <div className="flex flex-col gap-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-mint">
                End of course
              </span>
              <span className="text-sm font-medium text-text-primary group-hover:text-mint">
                Back to syllabus
              </span>
            </div>
            <ArrowRight
              className="h-5 w-5 text-mint transition group-hover:translate-x-1"
              aria-hidden
            />
          </Link>
        )}
      </section>

      {/* Issue #17 (a): course feedback prompt at the natural seam, when
          the user has just experienced the whole course. Only show on the
          last lesson - mid-course section quizzes get the lighter lesson-
          level thumbs widget on the reader page instead. */}
      {nextLesson === null && (
        <CourseFeedback courseId={courseId} courseTitle={courseTitle} />
      )}
    </div>
  );
}

function ReviewItem({
  index,
  answered
}: {
  index: number;
  answered: AnsweredQuestion;
}): ReactElement {
  const { question, chosenIndex, isCorrect, correctIndex, explanation } = answered;
  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-[var(--radius-card)] border p-5 md:p-6",
        isCorrect
          ? "border-mint/25 bg-bg-elevated"
          : "border-red-500/30 bg-bg-elevated"
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
            isCorrect
              ? "bg-mint text-bg-base"
              : "bg-red-500 text-white"
          )}
          aria-hidden
        >
          {isCorrect ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
        </span>
        <div className="flex flex-1 flex-col gap-1">
          <p className="text-[11px] uppercase tracking-[0.18em] text-text-muted tabular-nums">
            Question {(index + 1).toString().padStart(2, "0")}, {isCorrect ? "right" : "wrong"}
          </p>
          <p className="text-base font-medium leading-snug text-text-primary md:text-lg">
            {question.question}
          </p>
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-2 pl-9 text-sm md:grid-cols-2">
        <div className="flex flex-col gap-0.5">
          <dt className="text-[11px] uppercase tracking-wider text-text-muted">
            Your answer
          </dt>
          <dd
            className={cn(
              "leading-relaxed",
              isCorrect ? "text-text-primary" : "text-red-400"
            )}
          >
            {question.options[chosenIndex] ?? "(no answer)"}
          </dd>
        </div>
        {!isCorrect && correctIndex !== undefined && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-[11px] uppercase tracking-wider text-text-muted">
              Correct answer
            </dt>
            <dd className="leading-relaxed text-mint">
              {question.options[correctIndex]}
            </dd>
          </div>
        )}
      </dl>

      {explanation && (
        <div className="ml-9 rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 text-sm leading-relaxed text-text-secondary">
          {explanation}
        </div>
      )}
    </li>
  );
}

interface ScoreTier {
  label: string;
  copy: string;
  bandClass: string;
  labelClass: string;
}

function scoreTier(correct: number, total: number): ScoreTier {
  // Map score to band, scaled to a 5-question default but tolerant of any total.
  const ratio = correct / Math.max(1, total);
  if (ratio >= 0.8) {
    return {
      label: "Mastered",
      copy: "You held the concepts under pressure. Continue to the next lesson when you're ready.",
      bandClass: "border-mint/30 bg-mint-dim",
      labelClass: "text-mint"
    };
  }
  if (ratio >= 0.6) {
    return {
      label: "Solid",
      copy: "You got most of it. Skim the lesson again if anything in the review surprised you. A certificate needs at least 80% on every section quiz.",
      bandClass: "border-mint/25 bg-bg-elevated",
      labelClass: "text-mint"
    };
  }
  return {
    label: "Needs review",
    copy: "Worth another pass before moving on. The review below shows exactly which concepts to re-read. A certificate needs at least 80% on every section quiz.",
    bandClass: "border-red-500/30 bg-bg-elevated",
    labelClass: "text-red-500"
  };
}
