import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { InProgressCourse } from "@/lib/training/queries";

interface ContinueLearningProps {
  courses: InProgressCourse[];
}

function lessonUrl(c: InProgressCourse): string {
  return `/operations-academy/${c.slug}/${c.resumeLessonSlug}`;
}

function ProgressRow({ course, primary }: { course: InProgressCourse; primary: boolean }): ReactElement {
  const pct = Math.round((course.completedCount / course.totalLessons) * 100);
  return (
    <Link
      href={lessonUrl(course)}
      className={`group flex flex-col gap-3 rounded-[var(--radius-card)] border p-4 transition hover:border-mint/50 hover:shadow-[var(--shadow-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow ${
        primary ? "border-mint/40 bg-mint-dim/40" : "border-border bg-bg-elevated"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          {primary ? (
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mint">
              Pick up where you left off
            </span>
          ) : null}
          <h3 className="font-semibold leading-tight text-text-primary">{course.title}</h3>
          <p className="text-xs text-text-secondary">
            {course.completedCount} of {course.totalLessons} lessons
          </p>
        </div>
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-medium text-mint">
          Resume
          <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" aria-hidden />
        </span>
      </div>
      {/* Progress bar */}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-border"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${course.title}: ${pct}% complete`}
      >
        <div className="h-full rounded-full bg-mint" style={{ width: `${pct}%` }} />
      </div>
    </Link>
  );
}

/**
 * #346: "continue where you left off" on the profile page. Lists the courses
 * the user has started but not finished (most-recent first), each with progress
 * and a Resume link to the next incomplete lesson. Empty state nudges browsing.
 */
export function ContinueLearning({ courses }: ContinueLearningProps): ReactElement {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-text-primary">Continue where you left off</h2>
      {courses.length === 0 ? (
        <div className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4">
          <p className="text-sm text-text-secondary">
            You have not started a course yet.{" "}
            <Link
              href="/operations-academy"
              className="font-medium text-mint underline-offset-2 hover:underline"
            >
              Browse courses
            </Link>{" "}
            to begin.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {courses.map((c, i) => (
            <ProgressRow key={c.slug} course={c} primary={i === 0} />
          ))}
        </div>
      )}
    </section>
  );
}
