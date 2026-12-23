"use client";

import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";

interface LessonPagerProps {
  currentIndex: number;
  totalSections: number;
  onPrev: () => void;
  onNext: () => void;
  /** Optional label shown next to the next-arrow when this is the last section
   *  (typically "Take the section quiz"). */
  nextLabel?: string;
  /** When set AND this is the last section, render the next button as a
   *  client-side <Link> instead of triggering onNext. Used to jump to the
   *  section-quiz route from the end of the lesson reader. */
  nextHref?: string;
  /** When true, disables the next button. Used by training-video gating to
   *  block advancement until the current section's video has played through. */
  nextDisabled?: boolean;
}

/**
 * In-lesson section pager. Sits at the foot of each section's body.
 * Premium feel: large hit target, clear ratio (Section 3 of 11), tabular nums.
 */
export function LessonPager({
  currentIndex,
  totalSections,
  onPrev,
  onNext,
  nextLabel,
  nextHref,
  nextDisabled = false
}: LessonPagerProps): ReactElement {
  const isFirst = currentIndex <= 1;
  const isLast = currentIndex >= totalSections;
  const nextText = isLast ? (nextLabel ?? "Finish lesson") : "Next section";

  // h-11 (44px) on mobile to clear WCAG 2.5.5 AAA tap targets; sm:h-auto +
  // py-2.5 returns to the original 36px height on desktop where the buttons
  // sit alongside other controls and an oversized pill would feel heavy.
  const nextButtonClass =
    "inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 text-sm font-medium text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow sm:h-auto sm:py-2.5";

  return (
    <nav
      aria-label="Lesson section navigation"
      className="mt-12 flex flex-col gap-4 border-t border-border pt-8 sm:flex-row sm:items-center sm:justify-between"
    >
      <button
        type="button"
        onClick={onPrev}
        disabled={isFirst}
        className={cn(
          "inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius-pill)] border border-border bg-bg-elevated px-5 text-sm font-medium text-text-primary transition sm:h-auto sm:py-2.5",
          isFirst
            ? "cursor-not-allowed opacity-40"
            : "hover:border-border-active hover:shadow-[var(--shadow-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        )}
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        Previous section
      </button>

      <span className="text-xs uppercase tracking-[0.18em] text-text-muted tabular-nums">
        Section {currentIndex.toString().padStart(2, "0")} of {totalSections.toString().padStart(2, "0")}
      </span>

      {isLast && nextHref ? (
        nextDisabled ? (
          <span
            aria-disabled="true"
            className={cn(nextButtonClass, "cursor-not-allowed opacity-40")}
          >
            {nextText}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </span>
        ) : (
          <Link href={nextHref} className={nextButtonClass}>
            {nextText}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )
      ) : (
        <button
          type="button"
          onClick={onNext}
          disabled={nextDisabled}
          className={cn(nextButtonClass, nextDisabled && "cursor-not-allowed opacity-40")}
        >
          {nextText}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      )}
    </nav>
  );
}
