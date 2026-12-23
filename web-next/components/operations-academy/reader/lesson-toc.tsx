"use client";

import type { ReactElement } from "react";
import { Check, Lock } from "lucide-react";
import { cn } from "@/lib/cn";
import type { LessonSection } from "@/lib/training/sectionize";

interface LessonTocProps {
  sections: LessonSection[];
  activeIndex: number;
  onSectionClick: (index: number) => void;
  /** Set of section slugs the user has already completed (video mode only). */
  completedSlugs?: Set<string>;
  /** When true, future sections are not clickable; completed sections show a
   *  check icon and remain clickable so a user can rewatch. Active section
   *  shows the standard mint dot. */
  videoMode?: boolean;
}

type DotState = "default" | "current" | "past" | "completed" | "locked";

/**
 * Sticky left-rail TOC for the lesson reader.
 *
 * Renders the H2 list as a vertical reading-progress map. Active section
 * gets a mint dot + bold treatment; visited sections fade slightly so the
 * eye tracks "where I am" instantly. In video mode, future sections are
 * locked and completed sections show a check.
 */
export function LessonToc({
  sections,
  activeIndex,
  onSectionClick,
  completedSlugs,
  videoMode = false
}: LessonTocProps): ReactElement {
  // Once every section in the lesson is complete, the whole TOC unlocks
  // so the user can rewatch any section freely (matches the affordance
  // shown in screenshot 9 where all four sections show checks).
  const allComplete = videoMode
    && completedSlugs !== undefined
    && sections.every((s) => completedSlugs.has(s.slug));

  return (
    <nav aria-label="Lesson sections" className="flex flex-col gap-1.5">
      <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.18em] text-text-muted">
        In this lesson
      </p>
      <ol className="flex flex-col">
        {sections.map((s) => {
          const state: DotState = computeState({
            sectionIndex: s.index,
            sectionSlug: s.slug,
            activeIndex,
            videoMode,
            completedSlugs,
            allComplete
          });
          const clickable = !videoMode || state !== "locked";
          const label = s.heading ?? "Introduction";
          return (
            <li key={s.slug} className="relative">
              <button
                type="button"
                // Phase 3.6 a11y H-10: aria-disabled (not native disabled)
                // keeps locked sections in the tab order so screen-reader
                // users can navigate to them and hear "dimmed, locked"
                // instead of being silently skipped. The onClick already
                // no-ops via the `clickable` guard.
                onClick={() => clickable && onSectionClick(s.index)}
                aria-current={state === "current" ? "step" : undefined}
                aria-disabled={state === "locked" ? "true" : undefined}
                className={cn(
                  "group flex w-full items-start gap-3 py-2 pr-2 text-left text-[13px] leading-snug transition",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow rounded-sm",
                  state === "current"
                    ? "cursor-pointer text-text-primary font-medium"
                    : state === "past" || state === "completed"
                      ? "cursor-pointer text-text-muted hover:text-text-primary"
                      : state === "locked"
                        ? "cursor-not-allowed text-text-muted/60"
                        : "cursor-pointer text-text-secondary hover:text-text-primary"
                )}
              >
                <Marker state={state} />
                <span className="flex-1">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function computeState(args: {
  sectionIndex: number;
  sectionSlug: string;
  activeIndex: number;
  videoMode: boolean;
  completedSlugs?: Set<string>;
  allComplete: boolean;
}): DotState {
  if (args.videoMode) {
    // When the lesson is fully complete, treat every section as "completed"
    // so the user can rewatch any of them. The active section still shows
    // the "current" mint dot, not a check.
    if (args.allComplete) {
      if (args.sectionIndex === args.activeIndex) return "current";
      return "completed";
    }
    if (args.sectionIndex === args.activeIndex) return "current";
    if (args.completedSlugs?.has(args.sectionSlug)) return "completed";
    return "locked";
  }
  if (args.sectionIndex === args.activeIndex) return "current";
  if (args.sectionIndex < args.activeIndex) return "past";
  return "default";
}

function Marker({ state }: { state: DotState }): ReactElement {
  if (state === "completed") {
    return (
      <span
        className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-mint/20 text-mint"
        aria-hidden
      >
        <Check className="h-2.5 w-2.5" strokeWidth={3} />
      </span>
    );
  }
  if (state === "locked") {
    return (
      <span
        className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-text-muted/40"
        aria-hidden
      >
        <Lock className="h-2.5 w-2.5" />
      </span>
    );
  }
  return (
    <span
      className={cn(
        "mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full transition",
        state === "current"
          ? "bg-mint shadow-[0_0_0_3px_var(--mint-soft)]"
          : state === "past"
            ? "bg-text-muted/60"
            : "bg-border"
      )}
      aria-hidden
    />
  );
}
