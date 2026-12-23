"use client";

import { useState, type ReactElement } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import type { QuizQuestion } from "@/lib/training/types";
import { recordQuizAttempt } from "@/lib/training/progress-actions";
import { SectionQuizResult, type AnsweredQuestion } from "./section-quiz-result";

interface SectionQuizClientProps {
  courseSlug: string;
  courseId: string;
  courseTitle: string;
  lessonId: string;
  lessonSlug: string;
  lessonTitle: string;
  questions: QuizQuestion[];
  /** Optional next-lesson info; null when this is the last lesson in the course. */
  nextLesson: { slug: string; title: string } | null;
}

interface Choice {
  question: QuizQuestion;
  chosenIndex: number;
}

const SAVE_ERROR = "We couldn't save your attempt. Your answers are still here. Try again.";

/**
 * One-question-at-a-time section quiz. No timer.
 *
 * The browser has no answer key. After the last question, the server grades
 * and saves the attempt. The review shows which questions were wrong, and the
 * correct answers only after a passed attempt.
 */
export function SectionQuizClient({
  courseSlug,
  courseId,
  courseTitle,
  lessonId,
  lessonSlug,
  lessonTitle,
  questions,
  nextLesson
}: SectionQuizClientProps): ReactElement {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<AnsweredQuestion[] | null>(null);

  const total = questions.length;
  const current = questions[currentIndex];
  const isLast = currentIndex + 1 === total;

  if (total === 0) {
    return (
      <EmptyState
        courseSlug={courseSlug}
        courseTitle={courseTitle}
        lessonSlug={lessonSlug}
      />
    );
  }

  if (answers) {
    return (
      <SectionQuizResult
        courseSlug={courseSlug}
        courseId={courseId}
        courseTitle={courseTitle}
        lessonSlug={lessonSlug}
        lessonTitle={lessonTitle}
        answers={answers}
        nextLesson={nextLesson}
      />
    );
  }

  const finish = async (all: Choice[]): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      const result = await recordQuizAttempt(
        lessonId,
        all.map((c) => ({ questionId: c.question.id, chosenIndex: c.chosenIndex }))
      );
      const graded = new Map(result.results?.map((r) => [r.questionId, r]));
      const reviewed = all.flatMap((c) => {
        const grade = graded.get(c.question.id);
        return grade ? [{ ...c, ...grade }] : [];
      });
      if (!result.ok || reviewed.length !== all.length) {
        console.error("[section-quiz] save failed:", result.reason);
        setSaveError(SAVE_ERROR);
        return;
      }
      setAnswers(reviewed);
    } catch (err) {
      console.error("[section-quiz] save threw:", err);
      setSaveError(SAVE_ERROR);
    } finally {
      setSaving(false);
    }
  };

  const handleNext = (): void => {
    if (selected === null || saving) return;
    const all = [...choices, { question: current, chosenIndex: selected }];
    if (isLast) {
      void finish(all);
      return;
    }
    setChoices(all);
    setSelected(null);
    setCurrentIndex((i) => i + 1);
  };

  return (
    <div className="-my-4 flex flex-col gap-8 pb-16">
      {/* Sticky context bar, mirrors the lesson reader */}
      <div className="sticky top-0 z-30 -mx-4 flex flex-col gap-1.5 border-b border-border bg-bg-base/85 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
        <div className="flex items-center justify-between gap-3 text-xs">
          <Link
            href={`/operations-academy/${courseSlug}/${lessonSlug}`}
            className="inline-flex items-center gap-1.5 text-text-muted hover:text-mint"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            Back to lesson
          </Link>
          <span className="text-text-muted tabular-nums">
            Question {currentIndex + 1} of {total}
          </span>
        </div>
        <ProgressBar current={currentIndex} total={total} />
      </div>

      {/* Header */}
      <header className="flex flex-col gap-3 pt-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Section quiz
        </p>
        <h1 className="text-3xl font-semibold leading-[1.08] tracking-[-0.025em] text-text-primary md:text-[2.75rem]">
          {lessonTitle}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-text-secondary md:text-base">
          {courseTitle}. Five questions sampled from this lesson&apos;s pool. No timer.
          Pick the strongest answer. You see the correct answers after you pass.
        </p>
      </header>

      {/* Question */}
      <div className="flex max-w-[820px] flex-col gap-6">
        <p className="text-xs uppercase tracking-[0.18em] text-text-muted tabular-nums">
          Question {(currentIndex + 1).toString().padStart(2, "0")} of{" "}
          {total.toString().padStart(2, "0")}
        </p>

        {/* Phase 3.6 a11y H-8 (P3.3): pick-one-of-N is now native
            <fieldset>/<legend> + <input type="radio">. Screen readers
            announce "radio button, A. Indica is sedating..., 1 of 4" instead
            of "button, pressed". Native radios get arrow-key navigation
            within the group for free; the visible card UI is rendered via
            <label> wrapping the (sr-only) radio input. */}
        <fieldset className="flex flex-col gap-3 border-0 p-0">
          <legend className="text-xl font-semibold leading-snug tracking-tight text-text-primary md:text-2xl">
            {current.question}
          </legend>
          {current.options.map((option, idx) => (
            <OptionCard
              key={`${current.id}-${idx}`}
              questionId={current.id}
              index={idx}
              label={option}
              selected={selected === idx}
              disabled={saving}
              onSelect={() => setSelected(idx)}
            />
          ))}
        </fieldset>

        {saveError && (
          <p role="alert" className="text-sm leading-relaxed text-red-400">
            {saveError}
          </p>
        )}

        {/* Action bar */}
        <div className="mt-4 flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-text-muted tabular-nums">
            {choices.length} answered, {total - choices.length} to go
          </span>
            <button
              type="button"
              onClick={handleNext}
              disabled={selected === null || saving}
              className={cn(
                "inline-flex items-center justify-center gap-2 rounded-[var(--radius-pill)] px-6 py-3 text-sm font-medium transition",
                selected === null || saving
                  ? "cursor-not-allowed border border-border bg-bg-elevated text-text-muted"
                  : "bg-mint text-bg-base shadow-[var(--shadow-button)] hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
              )}
            >
              {saving ? "Checking your answers…" : isLast ? "See your score" : "Next question"}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
        </div>
      </div>
    </div>
  );
}

interface OptionCardProps {
  questionId: string;
  index: number;
  label: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}

function OptionCard({
  questionId,
  index,
  label,
  selected,
  disabled,
  onSelect
}: OptionCardProps): ReactElement {
  // Letter label A/B/C/D for visual anchor.
  const letter = String.fromCharCode(65 + index);

  // Phase 3.6 a11y H-8 (P3.3): the visible card is a <label> wrapping a
  // visually-hidden native <input type="radio">. Screen readers announce
  // the proper "radio button, [letter] [text], N of N" semantics; arrow
  // keys cycle within the parent <fieldset> automatically. focus-within
  // moves the visible focus ring onto the label whenever the underlying
  // input has focus.
  return (
    <label
      className={cn(
        "group flex w-full cursor-pointer items-start gap-4 rounded-[var(--radius-card)] border p-4 text-left transition md:p-5",
        "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-mint-glow",
        selected
          ? "border-mint bg-mint-dim shadow-[var(--shadow-hover)]"
          : "border-border bg-bg-elevated hover:border-border-active hover:shadow-[var(--shadow-hover)]",
        disabled && "cursor-default"
      )}
    >
      <input
        type="radio"
        name={`section-quiz-${questionId}`}
        value={index}
        checked={selected}
        disabled={disabled}
        onChange={onSelect}
        className="sr-only"
      />
      <span
        className={cn(
          "mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums",
          selected
            ? "border-mint bg-mint text-bg-base"
            : "border-border bg-bg-base text-text-muted group-hover:border-border-active"
        )}
        aria-hidden
      >
        {letter}
      </span>
      <span className="flex-1 text-sm leading-relaxed text-text-primary md:text-base">
        {label}
      </span>
    </label>
  );
}

function ProgressBar({
  current,
  total
}: {
  current: number;
  total: number;
}): ReactElement {
  const pct = Math.round((current / Math.max(1, total)) * 100);
  return (
    <div
      className="h-0.5 w-full overflow-hidden rounded-full bg-border"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      // aria-valuetext gives SR users useful step context (1 of 8) instead
      // of "55%" — review M-15 a11y.
      aria-valuetext={`Question ${current} of ${total}`}
      aria-label="Section quiz progress"
    >
      <div
        className="h-full bg-mint transition-[width] duration-300 ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function EmptyState({
  courseSlug,
  courseTitle,
  lessonSlug
}: {
  courseSlug: string;
  courseTitle: string;
  lessonSlug: string;
}): ReactElement {
  return (
    <div className="flex flex-col items-center gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-8 text-center md:p-12">
      <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
        Section quiz
      </p>
      <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
        No questions yet for this lesson.
      </h1>
      <p className="max-w-md text-sm leading-relaxed text-text-secondary">
        The section quiz is being authored. Continue with {courseTitle} for now.
      </p>
      <Link
        href={`/operations-academy/${courseSlug}/${lessonSlug}`}
        className="mt-2 inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-border-active bg-transparent px-5 py-2.5 text-sm font-medium text-text-primary transition hover:bg-bg-elevated/50"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        Back to lesson
      </Link>
    </div>
  );
}
