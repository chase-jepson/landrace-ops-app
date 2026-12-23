import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

interface CatalogHeroProps {
  totalCourses: number;
  totalLessons: number;
  totalVideoHours: number;
  coreCourseSlug?: string;
}

/**
 * Hero band for the Operations Academy catalog.
 * Editorial / publication-quality typographic treatment, theme-aware.
 *
 * Copy contract:
 *   - Drop "operators / not influencers" voice, sounds peer-authored.
 *   - Lead with the discipline frame, not the authorship.
 *   - "Section quizzes" replaces "quiz questions" everywhere.
 *   - Single primary CTA in hero (Pick your path). References live in the
 *     footer card on this page; not promoted in the hero.
 *
 * Brand-voice pass (#353, 2026-05-22): dropped the spelled-out, stale counts
 * from the description ("Eleven courses... Five thousand one hundred...") - the
 * live Stat row below already shows accurate numbers, and the voice guide
 * favors real counts over prose numerals. Description now leads with the
 * operator outcome + the cannabis-specific discipline, no hardcoded totals.
 */
export function CatalogHero({
  totalCourses,
  totalLessons,
  totalVideoHours,
  coreCourseSlug
}: CatalogHeroProps): ReactElement {
  return (
    <section className="relative overflow-hidden rounded-[var(--radius-card)] border border-border bg-bg-elevated">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 -top-32 h-80 w-80 rounded-full bg-mint/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -left-20 -bottom-20 h-64 w-64 rounded-full bg-mint/5 blur-3xl"
      />

      <div className="relative flex flex-col gap-8 px-8 py-12 md:px-12 md:py-16">
        <div className="flex flex-col gap-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
            Operations Academy
          </p>
          <h1 className="max-w-3xl text-4xl font-semibold leading-[1.1] tracking-tight text-text-primary md:text-5xl">
            Cannabis retail mastery, structured.
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-text-secondary md:text-lg">
            Turn your staff into cannabis retail experts. Disciplined retail
            playbooks rebuilt for the cannabis context: 280E, Metrc,
            sealed-state markets, and a customer who needs equal parts product
            education and trust.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link
            href="#paths"
            className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 py-2.5 text-sm font-medium text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
          >
            Pick your path
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          {coreCourseSlug && (
            <Link
              href={`/operations-academy/${coreCourseSlug}`}
              className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-border-active bg-transparent px-5 py-2.5 text-sm font-medium text-text-primary transition hover:bg-bg-elevated/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
            >
              Start with Core Cannabis
            </Link>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-border pt-6 text-sm text-text-muted">
          <Stat label="courses" value={totalCourses.toString()} />
          <Stat label="lessons" value={totalLessons.toString()} />
          <Stat label="hours of video" value={totalVideoHours.toString()} />
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="text-xl font-semibold text-text-primary tabular-nums">{value}</span>
      <span className="text-[11px] uppercase tracking-wider text-text-muted">{label}</span>
    </span>
  );
}
