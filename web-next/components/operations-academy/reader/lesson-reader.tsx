"use client";

import { useCallback, useEffect, useMemo, useState, useRef, type ReactElement, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ListChecks, Menu } from "lucide-react";
import { MarkdownView } from "@/components/MarkdownView";
import { cn } from "@/lib/cn";
import { LessonToc } from "./lesson-toc";
import { LessonPager } from "./lesson-pager";
import { SectionVideoPlayer } from "./section-video-player";
import { LessonFeedback } from "./lesson-feedback";
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerBody,
  DrawerClose
} from "@/components/ui/drawer";
import type { LessonSection } from "@/lib/training/sectionize";
import type { SectionVideo } from "@/lib/training/section-videos-queries";
import { markLessonComplete } from "@/lib/training/progress-actions";
import { markSectionComplete } from "@/lib/training/section-progress-actions";

interface LessonReaderProps {
  courseSlug: string;
  courseTitle: string;
  lessonId: string;
  lessonSlug: string;
  lessonTitle: string;
  lessonOrder: number;
  totalLessons: number;
  estimatedMinutes: number;
  summary: string;
  keyTakeaways: string[];
  sections: LessonSection[];
  prevLesson: { slug: string; title: string } | null;
  nextLesson: { slug: string; title: string } | null;
  /** When non-null and length matches sections, render videos instead of prose. */
  videos?: SectionVideo[] | null;
  /** Set of section slugs the signed-in user has already completed. */
  completedSectionSlugs?: Set<string>;
  /** Issue #52: optional right-rail slot (workbook). Server-rendered upstream. */
  rightRail?: ReactNode;
}

/**
 * The premium lesson reader.
 *
 * Layout:
 *   - Sticky top bar: course context, lesson position, minute count
 *   - Two-column on desktop: left rail TOC (sticky) + center content (max 720px)
 *   - In-section pager (Section X of N) at the bottom of each section's body
 *   - Lesson-end footer: prev/next lesson, take-the-section-quiz CTA when
 *     quiz exists (wired to ?quiz=1 in a future pass)
 *
 * State:
 *   - Active section index lives in the URL (?s=N) so refresh + share work
 *   - "Section 1" omits the param to keep the canonical URL clean
 */
export function LessonReader(props: LessonReaderProps): ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const contentRef = useRef<HTMLDivElement | null>(null);

  // Default to section 1 (or "intro" when an intro section exists).
  const sectionFromUrl = parseInt(searchParams.get("s") ?? "1", 10);
  const [activeIndex, setActiveIndex] = useState<number>(
    Number.isFinite(sectionFromUrl) && sectionFromUrl >= 1 && sectionFromUrl <= props.sections.length
      ? sectionFromUrl
      : 1
  );

  // Keep activeIndex in sync if the user clicks browser-back/forward.
  useEffect(() => {
    const fromUrl = parseInt(searchParams.get("s") ?? "1", 10);
    const next =
      Number.isFinite(fromUrl) && fromUrl >= 1 && fromUrl <= props.sections.length
        ? fromUrl
        : 1;
    if (next !== activeIndex) setActiveIndex(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const updateUrl = useCallback(
    (nextIndex: number) => {
      const params = new URLSearchParams(searchParams.toString());
      if (nextIndex <= 1) params.delete("s");
      else params.set("s", nextIndex.toString());
      const qs = params.toString();
      const href = qs ? `?${qs}` : window.location.pathname;
      router.replace(href, { scroll: false });
    },
    [router, searchParams]
  );

  // Track which sections the user has completed (server-persisted set, plus
  // any sections completed during this client session).
  const [completed, setCompleted] = useState<Set<string>>(
    () => props.completedSectionSlugs ?? new Set()
  );
  // Did the *current* section's video just play through? Used to enable Next.
  const [currentSectionEnded, setCurrentSectionEnded] = useState(false);
  // Mobile sections sheet - open state lifted here so a section tap inside
  // the sheet can close it after navigating.
  const [tocSheetOpen, setTocSheetOpen] = useState(false);

  // Pass 2 — landscape immersive mode. Stamp a body-level data attribute
  // while a lesson is mounted so global CSS rules in globals.css can hide
  // the app-shell topbar + lesson chrome on short landscape viewports.
  // Body-level signal is the cleanest way to reach across the layout
  // boundary without prop-drilling or context plumbing. Cleaned up on
  // unmount so it never leaks to other routes.
  useEffect(() => {
    document.body.dataset.landscapeImmersive = "lesson";
    return () => {
      delete document.body.dataset.landscapeImmersive;
    };
  }, []);

  const inVideoMode = Boolean(props.videos && props.videos.length === props.sections.length);

  // Whenever the active section changes, reset the "ended" flag based on
  // whether that section was already completed in a prior session.
  const activeSectionForEffect = props.sections.find((s) => s.index === activeIndex);
  useEffect(() => {
    if (!activeSectionForEffect) return;
    setCurrentSectionEnded(completed.has(activeSectionForEffect.slug));
  }, [activeSectionForEffect, completed]);

  // Once the user has completed every section, the lesson unlocks and they
  // can jump anywhere (rewatch mode). Same affordance as the TOC.
  const allComplete = inVideoMode && props.sections.every((s) => completed.has(s.slug));

  const goTo = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(1, Math.min(props.sections.length, nextIndex));
      // In video mode, block forward jumps past the frontier (lowest non-completed)
      // unless the current section just finished playing OR the lesson is
      // fully complete.
      if (inVideoMode && !allComplete) {
        const target = props.sections.find((s) => s.index === clamped);
        if (target && clamped > activeIndex && !completed.has(target.slug) && !currentSectionEnded) {
          return;
        }
      }
      setActiveIndex(clamped);
      const newSection = props.sections.find((s) => s.index === clamped);
      setCurrentSectionEnded(newSection ? completed.has(newSection.slug) : false);
      updateUrl(clamped);
      if (contentRef.current) {
        contentRef.current.scrollIntoView({ block: "start", behavior: "smooth" });
      }
    },
    [props.sections, props.sections.length, updateUrl, inVideoMode, allComplete, activeIndex, completed, currentSectionEnded]
  );

  const activeSection = useMemo(
    () => props.sections.find((s) => s.index === activeIndex) ?? props.sections[0],
    [props.sections, activeIndex]
  );

  const isLastSection = activeIndex >= props.sections.length;

  // Stamp lesson completion the first time the reader reaches the last
  // section. Once-per-mount guard via ref so re-renders (e.g. URL state
  // changes) don't refire the action. Action is a server no-op when the
  // user is anonymous, so unconditionally calling is safe.
  //
  // handle the persist promise. A silent rejection here
  // leaves user_progress.completed_at null while the user thinks they
  // finished — the cert page later disagrees with no diagnostic. We catch
  // and surface a soft banner; we do NOT block the reader UI.
  const completedRef = useRef(false);
  const [completePersistError, setCompletePersistError] = useState<string | null>(null);
  useEffect(() => {
    if (!isLastSection || completedRef.current) return;
    completedRef.current = true;
    markLessonComplete(props.lessonId)
      .then((result) => {
        if (!result.ok) {
          console.error("[lesson-reader] markLessonComplete failed:", result);
          setCompletePersistError(
            "We couldn't save your lesson progress. Refresh to retry, otherwise your completion may not record."
          );
        }
      })
      .catch((err: unknown) => {
        console.error("[lesson-reader] markLessonComplete threw:", err);
        setCompletePersistError(
          "We couldn't save your lesson progress. Refresh to retry, otherwise your completion may not record."
        );
      });
  }, [isLastSection, props.lessonId]);

  if (!activeSection) {
    // Empty body, nothing to render. Show a graceful fallback.
    return (
      <div className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-8 text-center text-sm text-text-secondary">
        This lesson has no content yet. Check back soon.
      </div>
    );
  }

  return (
    <div className="lesson-immersive-root -my-4 flex flex-col gap-6 pb-16">
      {/* Sticky context bar — parks below the app-shell topbar (h-14, z-sticky=10)
          from page load. The page wrapper's `-my-4` (-16px) already eats most
          of the parent <main>'s py-6 (24px mobile) / py-10 (40px desktop). The
          extra negative top margin here closes the remaining gap so the bar's
          natural rest position sits flush under the topbar instead of needing
          a scroll to reach top-14. */}
      <div
        data-lesson-context-bar
        className="sticky top-14 z-[5] -mx-4 -mt-2 flex flex-col gap-1.5 border-b border-border bg-bg-base px-4 py-3 md:-mx-10 md:-mt-6 md:px-10"
      >
        <div className="flex items-center justify-between gap-3 text-xs">
          <Link
            href={`/operations-academy/${props.courseSlug}`}
            className="inline-flex items-center gap-1.5 text-text-muted hover:text-mint"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            {props.courseTitle}
          </Link>
          <span className="text-text-muted tabular-nums">
            Lesson {props.lessonOrder} of {props.totalLessons} • {props.estimatedMinutes} min
          </span>
        </div>
        <ProgressBar current={activeIndex} total={props.sections.length} />
      </div>

      {/* Lesson title block — tighter on mobile so the player gets above-fold
          treatment on iPhone widths. Summary hides on phones to keep the
          first scroll focused on the video. */}
      <header data-lesson-title-block className="flex flex-col gap-2 pt-4 md:gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Lesson {props.lessonOrder.toString().padStart(2, "0")}
        </p>
        <h1 className="text-[1.5rem] font-semibold leading-[1.12] tracking-[-0.022em] text-text-primary md:text-[2.75rem] md:leading-[1.08] md:tracking-[-0.025em]">
          {props.lessonTitle}
        </h1>
        {props.summary && (
          <p className="hidden max-w-2xl text-base leading-relaxed text-text-secondary md:block md:text-lg">
            {props.summary}
          </p>
        )}
      </header>

      {/* Three-column body on xl: TOC + reading column + workbook rail.
          TOC and workbook rails share width so the page reads balanced;
          center column shrinks accordingly (video + takeaways can fullscreen). */}
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)_320px]">
        {/* Left: TOC (hidden on mobile, sticky on desktop) */}
        <aside className="hidden lg:block">
          <div className="sticky top-32">
            <LessonToc
              sections={props.sections}
              activeIndex={activeIndex}
              onSectionClick={goTo}
              videoMode={inVideoMode}
              completedSlugs={completed}
            />
          </div>
        </aside>

        {/* Center: the reading experience */}
        <article
          ref={contentRef}
          className={cn(
            "scroll-mt-32",
            // Video mode gets a wider column so the 16:9 player and the
            // takeaways card both feel substantive. Prose mode keeps the
            // 720px reading-line cap that the rest of the academy uses.
            inVideoMode ? "max-w-[960px]" : "max-w-[720px]"
          )}
        >
          {/* Mobile-only top nav row: Previous / Sections sheet trigger / Next.
              Hidden on desktop (lg:hidden) where the left-rail TOC + bottom
              pager already cover navigation. Prev/Next mirror the bottom
              pager's gating - disabled at the boundaries and (in video mode)
              when the current section's video hasn't played through.

              On the last section we hide the top Next so the bottom-pager's
              "Take the section quiz" CTA is the only forward action - it's
              a route change, not a section advance, and a small pill icon
              would understate that. */}
          <Drawer open={tocSheetOpen} onOpenChange={setTocSheetOpen}>
            <div className="mb-4 flex items-center justify-between gap-2 lg:hidden">
              <button
                type="button"
                onClick={() => goTo(activeIndex - 1)}
                disabled={activeIndex <= 1}
                aria-label="Previous section"
                className={cn(
                  "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] border border-border bg-bg-elevated px-4 text-sm font-medium text-text-primary transition",
                  activeIndex <= 1
                    ? "cursor-not-allowed opacity-40"
                    : "hover:border-border-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
                )}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                Previous
              </button>

              <DrawerTrigger asChild>
                <button
                  type="button"
                  className="inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-[var(--radius-pill)] border border-border bg-bg-elevated px-4 text-sm font-medium text-text-primary transition hover:border-border-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
                  aria-label={`Section ${activeIndex} of ${props.sections.length}. Open sections list.`}
                >
                  <Menu className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="truncate tabular-nums">
                    {activeIndex.toString().padStart(2, "0")} / {props.sections.length.toString().padStart(2, "0")}
                  </span>
                </button>
              </DrawerTrigger>

              {!isLastSection && (
                <button
                  type="button"
                  onClick={() => goTo(activeIndex + 1)}
                  disabled={inVideoMode && !currentSectionEnded && !completed.has(activeSection.slug)}
                  aria-label="Next section"
                  className={cn(
                    "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] bg-mint px-4 text-sm font-medium text-bg-base shadow-[var(--shadow-button)] transition",
                    inVideoMode && !currentSectionEnded && !completed.has(activeSection.slug)
                      ? "cursor-not-allowed opacity-40"
                      : "hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
                  )}
                >
                  Next
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
              )}
            </div>
            <DrawerContent side="bottom">
              <DrawerHeader>
                <DrawerTitle>In this lesson</DrawerTitle>
              </DrawerHeader>
              <DrawerBody>
                <LessonToc
                  sections={props.sections}
                  activeIndex={activeIndex}
                  onSectionClick={(index) => {
                    setTocSheetOpen(false);
                    goTo(index);
                  }}
                  videoMode={inVideoMode}
                  completedSlugs={completed}
                />
              </DrawerBody>
            </DrawerContent>
          </Drawer>
          {inVideoMode ? (
            <VideoSection
              key={activeSection.slug}
              video={props.videos!.find((v) => v.sectionSlug === activeSection.slug)!}
              onEnded={async () => {
                setCompleted((prev) => {
                  const next = new Set(prev);
                  next.add(activeSection.slug);
                  return next;
                });
                setCurrentSectionEnded(true);
                await markSectionComplete({
                  lessonSlug: props.lessonSlug,
                  sectionSlug: activeSection.slug
                });
              }}
            />
          ) : (
            <div className="lesson-prose">
              <MarkdownView markdown={activeSection.body} />
            </div>
          )}

          {/* In prose mode, the lesson-level takeaways appear at the very end.
              In video mode, each section already shows its own takeaways below
              its player (rendered by VideoSection). */}
          {!inVideoMode && isLastSection && props.keyTakeaways.length > 0 && (
            <KeyTakeaways takeaways={props.keyTakeaways} />
          )}

          <LessonPager
            currentIndex={activeIndex}
            totalSections={props.sections.length}
            onPrev={() => goTo(activeIndex - 1)}
            onNext={() => goTo(activeIndex + 1)}
            nextLabel="Take the section quiz"
            nextHref={`/operations-academy/${props.courseSlug}/${props.lessonSlug}/section-quiz`}
            nextDisabled={inVideoMode && !currentSectionEnded && !completed.has(activeSection.slug)}
          />

          {/* Inter-lesson navigation */}
          {isLastSection && (
            <InterLessonNav
              courseSlug={props.courseSlug}
              prevLesson={props.prevLesson}
              nextLesson={props.nextLesson}
            />
          )}

          {/* Issue #17 (b): mid-lesson thumbs up/down, after the user has
              reached the end of the body but before they leave the page. */}
          {isLastSection && <LessonFeedback lessonId={props.lessonId} />}

          {isLastSection && completePersistError && (
            <div
              role="alert"
              aria-live="polite"
              className="mt-6 rounded-[var(--radius-card)] border border-red-500/40 bg-red-500/10 p-4 text-sm leading-relaxed text-red-400 md:p-5"
            >
              {completePersistError}
            </div>
          )}

          {/* Issue #52: inline workbook below the content on tablet+mobile.
              On xl+ widths the same content renders as a sticky right rail
              instead, so the user always has the prompts in view as they
              move through sections. */}
          {props.rightRail ? (
            <div className="mt-10 xl:hidden">{props.rightRail}</div>
          ) : null}
        </article>

        {/* Right: workbook rail (issue #52) or empty. Hidden below xl;
            on smaller breakpoints we surface the workbook on the standalone
            /workbook subroute instead of crowding the reader. */}
        <aside className="hidden xl:block">
          {props.rightRail ? <div className="sticky top-32">{props.rightRail}</div> : null}
        </aside>
      </div>
    </div>
  );
}

function ProgressBar({ current, total }: { current: number; total: number }): ReactElement {
  const pct = Math.round((current / Math.max(1, total)) * 100);
  return (
    <div
      className="h-0.5 w-full overflow-hidden rounded-full bg-border"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label="Lesson section progress"
    >
      <div
        className="h-full bg-mint transition-[width] duration-300 ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function VideoSection({
  video,
  onEnded
}: {
  video: SectionVideo;
  onEnded: () => void;
}): ReactElement {
  return (
    <div className="flex flex-col gap-8">
      <SectionVideoPlayer
        videoUrl={video.videoUrl}
        captionsUrl={video.captionsUrl}
        posterUrl={video.posterUrl}
        onEnded={onEnded}
      />
      {video.takeaways.length > 0 && <KeyTakeaways takeaways={video.takeaways} />}
    </div>
  );
}

function KeyTakeaways({ takeaways }: { takeaways: string[] }): ReactElement {
  return (
    <section
      aria-label="Key takeaways"
      className="mt-12 rounded-[var(--radius-card)] border border-mint/30 bg-bg-elevated p-6 md:p-8"
    >
      <div className="mb-4 flex items-center gap-2">
        <ListChecks className="h-4 w-4 text-mint" aria-hidden />
        <h2 className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Key takeaways
        </h2>
      </div>
      <ul className="flex flex-col gap-3">
        {takeaways.map((t, i) => (
          <li
            key={i}
            className="flex gap-3 text-sm leading-relaxed text-text-primary"
          >
            <span className="mt-1.5 inline-block h-1 w-1 shrink-0 rounded-full bg-mint" aria-hidden />
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function InterLessonNav({
  courseSlug,
  prevLesson,
  nextLesson
}: {
  courseSlug: string;
  prevLesson: { slug: string; title: string } | null;
  nextLesson: { slug: string; title: string } | null;
}): ReactElement {
  return (
    <nav
      aria-label="Adjacent lessons"
      className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2"
    >
      {prevLesson ? (
        <Link
          href={`/operations-academy/${courseSlug}/${prevLesson.slug}`}
          className="group flex flex-col gap-1 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-5 transition hover:border-border-active hover:shadow-[var(--shadow-hover)]"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-text-muted">
            <ArrowLeft className="h-3 w-3" aria-hidden />
            Previous lesson
          </span>
          <span className="text-sm font-medium text-text-primary group-hover:text-mint">
            {prevLesson.title}
          </span>
        </Link>
      ) : (
        <div />
      )}
      {nextLesson ? (
        <Link
          href={`/operations-academy/${courseSlug}/${nextLesson.slug}`}
          className="group flex flex-col items-end gap-1 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-5 text-right transition hover:border-border-active hover:shadow-[var(--shadow-hover)]"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-text-muted">
            Next lesson
            <ArrowRight className="h-3 w-3" aria-hidden />
          </span>
          <span className="text-sm font-medium text-text-primary group-hover:text-mint">
            {nextLesson.title}
          </span>
        </Link>
      ) : (
        <Link
          href={`/operations-academy/${courseSlug}`}
          className="group flex flex-col items-end gap-1 rounded-[var(--radius-card)] border border-mint/30 bg-bg-elevated p-5 text-right transition hover:border-mint/60 hover:shadow-[var(--shadow-hover)]"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-mint">
            Course complete
            <ArrowRight className="h-3 w-3" aria-hidden />
          </span>
          <span className="text-sm font-medium text-text-primary group-hover:text-mint">
            Back to syllabus
          </span>
        </Link>
      )}
    </nav>
  );
}
