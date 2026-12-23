import type { ReactElement } from "react";
import Link from "next/link";
import { Check, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import type { CurriculumArea, LessonSummary } from "@/lib/training/types";

interface CurriculumSyllabusProps {
  courseSlug: string;
  curriculumAreas: CurriculumArea[];
  lessons: LessonSummary[];
  /** Set of lesson IDs the signed-in user has completed. Empty for anonymous users. */
  completedLessonIds?: Set<string>;
}

/**
 * Premium chaptered syllabus.
 *
 * Each area renders as a section with eyebrow + ordered lesson list.
 * Capstone lessons (slug starts with `capstone-` OR area name === 'Capstone')
 * get a subtle gold-tone treatment to signal the test-of-mastery moment.
 *
 * Lessons not appearing in any curriculum_area fall through into a
 * "Other Lessons" bucket so nothing gets dropped, important for stub
 * courses where curriculum_areas hasn't been authored yet.
 */
export function CurriculumSyllabus({
  courseSlug,
  curriculumAreas,
  lessons,
  completedLessonIds
}: CurriculumSyllabusProps): ReactElement {
  const completed = completedLessonIds ?? new Set<string>();
  const lessonBySlug = new Map(lessons.map((l) => [l.slug, l]));
  const consumedSlugs = new Set<string>();

  // If curriculum_areas is empty, fall back to a single ungrouped section.
  const hasAreas = curriculumAreas.length > 0;

  return (
    <section className="flex flex-col gap-10">
      {hasAreas
        ? curriculumAreas.map((area, idx) => {
            const areaLessons = area.lessonSlugs
              .map((slug) => {
                const l = lessonBySlug.get(slug);
                if (l) consumedSlugs.add(slug);
                return l;
              })
              .filter((l): l is LessonSummary => Boolean(l));
            const isCapstone =
              area.area.toLowerCase().includes("capstone") ||
              areaLessons.every((l) => l.slug.startsWith("capstone"));
            return (
              <SyllabusArea
                key={area.area}
                courseSlug={courseSlug}
                areaIndex={idx + 1}
                areaTitle={area.area}
                lessons={areaLessons}
                isCapstone={isCapstone}
                completedLessonIds={completed}
              />
            );
          })
        : null}

      {/* Render any lessons that weren't placed in an area */}
      {(() => {
        const unbucketed = lessons.filter((l) => !consumedSlugs.has(l.slug));
        if (unbucketed.length === 0) return null;
        return (
          <SyllabusArea
            courseSlug={courseSlug}
            areaIndex={curriculumAreas.length + 1}
            areaTitle={hasAreas ? "Additional Lessons" : "Lessons"}
            lessons={unbucketed}
            isCapstone={false}
            completedLessonIds={completed}
          />
        );
      })()}
    </section>
  );
}

interface SyllabusAreaProps {
  courseSlug: string;
  areaIndex: number;
  areaTitle: string;
  lessons: LessonSummary[];
  isCapstone: boolean;
  completedLessonIds: Set<string>;
}

function SyllabusArea({
  courseSlug,
  areaIndex,
  areaTitle,
  lessons,
  isCapstone,
  completedLessonIds
}: SyllabusAreaProps): ReactElement {
  const totalMinutes = lessons.reduce((s, l) => s + (l.estimatedMinutes ?? 0), 0);
  const completedCount = lessons.filter((l) => completedLessonIds.has(l.id)).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
        <div className="flex items-baseline gap-3">
          <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-text-muted tabular-nums">
            Part {areaIndex.toString().padStart(2, "0")}
          </span>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-text-primary">
            {isCapstone && (
              <Sparkles className="h-4 w-4 text-mint" aria-hidden />
            )}
            {areaTitle}
          </h3>
        </div>
        <span className="text-xs text-text-muted tabular-nums">
          {completedCount > 0 ? (
            <span className="text-mint">
              {completedCount}/{lessons.length} done
            </span>
          ) : (
            <>
              {lessons.length} {lessons.length === 1 ? "lesson" : "lessons"}
            </>
          )}
          {" • "}
          {totalMinutes} min
        </span>
      </div>
      <ul className="flex flex-col">
        {lessons.map((l) => {
          const done = completedLessonIds.has(l.id);
          return (
            <li key={l.id}>
              <Link
                href={`/operations-academy/${courseSlug}/${l.slug}`}
                className="group flex items-baseline gap-4 border-b border-border/60 py-3.5 transition hover:bg-bg-elevated/40"
              >
                <span
                  className={cn(
                    "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-medium tabular-nums",
                    done
                      ? "bg-mint text-bg-base"
                      : "border border-border bg-transparent text-text-muted"
                  )}
                  aria-label={done ? "Completed" : undefined}
                >
                  {done ? (
                    <Check className="h-3 w-3" aria-hidden />
                  ) : (
                    l.order.toString().padStart(2, "0")
                  )}
                </span>
                <div className="flex-1 flex flex-col gap-0.5">
                  <span
                    className={cn(
                      "text-sm font-medium group-hover:text-mint",
                      done ? "text-text-secondary" : "text-text-primary"
                    )}
                  >
                    {l.title}
                  </span>
                  {l.summary && (
                    <span className="text-xs leading-relaxed text-text-secondary line-clamp-1">
                      {l.summary}
                    </span>
                  )}
                </div>
                <span className="shrink-0 text-xs text-text-muted tabular-nums">
                  {l.estimatedMinutes} min
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
