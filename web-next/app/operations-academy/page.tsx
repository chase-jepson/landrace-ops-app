import type { Metadata } from "next";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { listCoursesWithStats } from "@/lib/training/queries";
import type { CourseWithStats } from "@/lib/training/types";
import { CatalogHero } from "@/components/operations-academy/catalog/catalog-hero";
import { CourseCard } from "@/components/operations-academy/catalog/course-card";
import { ContentNotIncluded } from "@/components/operations-academy/content-not-included";
import { SectionHeader } from "@/components/operations-academy/catalog/section-header";
import { createServerClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Operations Academy"
};

// Role-track display order. Hardcoded, alphabetic
// puts Buyer between BOH and FOH which doesn't match the seat-by-seat
// progression. Order: front-line first, then leadership, then strategy.
const ROLE_ORDER = [
  "front-of-house",
  "back-of-house",
  "manager",
  "buyer",
  "operations-leader"
];

function roleSortIndex(roleSlug: string | null): number {
  if (!roleSlug) return 999;
  const i = ROLE_ORDER.indexOf(roleSlug);
  return i === -1 ? 999 : i;
}

export default async function OperationsAcademyPage(): Promise<ReactElement> {
  const courses = await listCoursesWithStats();
  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();

  let recommendedRoleSlug: string | null = null;
  let isAdmin = false;
  if (user) {
    const { data: profile } = await supabase
      .from("user_profiles")
      .select("role_slug, role")
      .eq("user_id", user.id)
      .maybeSingle();
    recommendedRoleSlug = profile?.role_slug ?? null;
    isAdmin = profile?.role === "admin";
  }

  const core = courses.find((c) => c.type === "core");
  const roleTracks = courses
    .filter((c) => c.type === "role")
    .sort((a, b) => roleSortIndex(a.roleSlug) - roleSortIndex(b.roleSlug));
  const electives = courses
    .filter((c) => c.type === "standalone")
    .sort((a, b) => a.title.localeCompare(b.title));

  const totalLessons = courses.reduce((s, c) => s + c.lessonCount, 0);
  const totalVideoHours = Math.round(
    courses.reduce((s, c) => s + c.totalMinutes, 0) / 60
  );

  return (
    <div className="-my-4 flex flex-col gap-12 pb-16">
      <CatalogHero
        totalCourses={courses.length}
        totalLessons={totalLessons}
        totalVideoHours={totalVideoHours}
        coreCourseSlug={core?.slug}
      />

      {courses.length === 0 && <ContentNotIncluded what="Course content" />}

      {/* #347: signed-out visitors get the same create-a-free-account path the
          homepage offers, framed for training, returning here after signup.
          Signed-in users skip this and go straight to the catalog. */}
      {!user && <SignedOutCta />}

      {/* Core path strip, required prerequisite */}
      {core && <CorePathStrip course={core} />}

      {/* Role tracks */}
      <section className="flex flex-col gap-6" id="paths">
        <SectionHeader
          eyebrow="Role tracks"
          title="Pick the path for your seat."
          description="Five end-to-end curricula built around the actual operating responsibilities of each role on the floor and in the office. Designed to make people materially better at their job, not pad a resume."
        />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {roleTracks.map((c) => (
            <CourseCard
              key={c.id}
              course={c}
              recommended={recommendedRoleSlug === c.roleSlug}
            />
          ))}
        </div>
      </section>

      {/* Electives */}
      <section className="flex flex-col gap-6">
        <SectionHeader
          eyebrow="Electives"
          title="Specialty modules for the operators who go deeper."
          description="Pick by problem set, not by job title. Compliance, financial acumen, opening a store, product expertise, advanced retail strategy. Each elective stands alone."
        />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {electives.map((c) => (
            <CourseCard key={c.id} course={c} />
          ))}
        </div>
      </section>

      {/* Reference library footer — admin-only as of 2026-04-29 */}
      {isAdmin && (
        <section className="flex flex-col gap-6">
          <SectionHeader
            eyebrow="Beyond courses"
            title="Reference library."
            description="Long-form articles that aren't structured as a course. Use them as primary research alongside your active coursework."
          />
          <Link
            href="/operations-academy/reference-library"
            className="group inline-flex items-center justify-between rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6 transition hover:border-border-active hover:shadow-[var(--shadow-hover)]"
          >
            <div className="flex flex-col gap-1">
              <p className="text-base font-semibold text-text-primary">
                Browse the reference library
              </p>
              <p className="text-sm text-text-secondary">
                Curated long-form articles across compliance, retail strategy,
                cannabis science, and operations.
              </p>
            </div>
            <ArrowRight
              className="h-5 w-5 text-text-muted transition group-hover:text-mint group-hover:translate-x-1"
              aria-hidden
            />
          </Link>
        </section>
      )}
    </div>
  );
}

/**
 * #347: signed-out conversion band for the Academy landing. Same create-a-free-
 * account path + pill treatment as the homepage CTA, framed for training, with
 * a return-to so the user lands back on the Academy after signing up.
 */
function SignedOutCta(): ReactElement {
  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-gradient-to-br from-mint/10 to-bg-base">
      <div className="flex flex-col items-start gap-4 px-8 py-8 md:flex-row md:items-center md:justify-between md:px-10">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-xl font-semibold tracking-tight text-text-primary md:text-2xl">
            Turn your staff into cannabis retail experts.
          </h2>
          <p className="max-w-xl text-sm text-text-secondary md:text-base">
            Create your account to start any course, track progress, and earn
            certifications.
          </p>
        </div>
        <Link
          href="/signup?next=/operations-academy"
          className="inline-flex shrink-0 items-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 py-2.5 text-sm font-bold text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        >
          Lead your market
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </section>
  );
}

function CorePathStrip({ course }: { course: CourseWithStats }): ReactElement {
  const totalHours = (course.totalMinutes / 60).toFixed(1);
  return (
    <Link
      href={`/operations-academy/${course.slug}`}
      className="group relative block overflow-hidden rounded-[var(--radius-card)] border border-mint/30 bg-bg-elevated transition hover:border-mint/50 hover:shadow-[var(--shadow-hover)]"
    >
      <div aria-hidden className="absolute inset-y-0 left-0 w-1 bg-mint" />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 top-1/2 h-72 w-72 -translate-y-1/2 rounded-full bg-mint/10 blur-3xl"
      />

      <div className="relative flex flex-col gap-6 p-8 md:flex-row md:items-center md:justify-between md:p-10">
        <div className="flex flex-col gap-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
            Start here • Required prerequisite
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-text-primary md:text-3xl">
            {course.title}
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-text-secondary md:text-base">
            {course.description}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-text-muted">
            <span className="tabular-nums">{course.lessonCount} lessons</span>
            <span aria-hidden>•</span>
            <span className="tabular-nums">{totalHours} hours</span>
            <span aria-hidden>•</span>
            <span className="tabular-nums">{course.totalQuestions} section quizzes</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 py-2.5 text-sm font-medium text-bg-base shadow-[var(--shadow-button)] transition group-hover:bg-mint/90">
          Begin Core Cannabis
          <ArrowRight className="h-4 w-4" aria-hidden />
        </div>
      </div>
    </Link>
  );
}
