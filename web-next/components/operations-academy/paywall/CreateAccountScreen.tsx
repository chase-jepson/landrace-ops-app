import type { ReactElement } from "react";
import Link from "next/link";
import { withNext } from "@/lib/auth/safe-next";

export interface CreateAccountScreenProps {
  course: {
    title: string;
    lessonCount: number;
    totalQuestions: number;
  };
  // Same-origin path to return to after signing up (this lesson). Threaded
  // into the Sign up / Sign in links so the user lands back here (#345).
  next: string;
}

/**
 * Free-account gate (#345). Shown for the `needs_account` verdict: an
 * anonymous visitor trying to open any lesson, Cannabis 101 included. The
 * course stays FREE; this just asks them to create a free profile first.
 *
 * Distinct from PaywallScreen (the paid gate for signed-in non-purchasers):
 * the copy is about a free profile unlocking access, not buying, and the CTA
 * carries the return-to.
 *
 * Visual treatment mirrors PaywallScreen / catalog-hero (radial mint blur,
 * mint eyebrow, large display title) so it reads as part of the course
 * experience, not a hard wall. D-04: zero em-dashes.
 */
export function CreateAccountScreen({ course, next }: CreateAccountScreenProps): ReactElement {
  return (
    <section className="relative mx-auto max-w-3xl overflow-hidden rounded-[var(--radius-card)] border border-border bg-bg-elevated">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 -top-32 h-80 w-80 rounded-full bg-mint/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -left-20 -bottom-20 h-64 w-64 rounded-full bg-mint/5 blur-3xl"
      />
      <div className="relative flex flex-col items-center gap-6 px-8 py-12 text-center md:px-12 md:py-16">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Create a free profile to unlock full access
        </p>
        <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-text-primary md:text-4xl">
          {course.title}
        </h1>
        <p className="max-w-xl text-sm text-text-secondary md:text-base">
          A free account unlocks every course and the training videos, including
          this one. {course.lessonCount} lessons, {course.totalQuestions} knowledge
          checks, and a shareable certificate. No payment required to start.
        </p>
        <div className="mt-2 flex flex-col items-center gap-3 sm:flex-row">
          <Link
            href={withNext("/signup", next)}
            className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] bg-mint px-6 py-3 text-sm font-medium text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90"
          >
            Create free profile
          </Link>
          <Link
            href={withNext("/signin", next)}
            className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-border px-6 py-3 text-sm font-medium text-text-primary transition hover:border-mint/50"
          >
            Sign in
          </Link>
        </div>
      </div>
    </section>
  );
}
