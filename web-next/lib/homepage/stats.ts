import { createServerClient } from "@/lib/supabase-server";

export interface AcademyStats {
  courses: number;
  lessons: number;
  videoHours: number;
}

// Fallback used when the DB query fails so the page renders real-ish numbers
// rather than zeros or an error. Keep roughly current; exact values are not
// load-bearing because the live query overrides them on success.
export const ACADEMY_FALLBACK: AcademyStats = {
  courses: 12,
  lessons: 284,
  videoHours: 126,
};

export function computeVideoHours(totalMinutes: number): number {
  return Math.ceil(totalMinutes / 60);
}

// Internal/test/reserved courses use the `__` slug prefix (see
// web-next/lib/training/queries.ts) - exclude them from public counts.
const RESERVED_PREFIX = "__";

export async function getAcademyStats(): Promise<AcademyStats> {
  try {
    const supabase = await createServerClient();

    const [coursesRes, lessonsRes] = await Promise.all([
      // #355: count only live courses. Coming-soon courses (is_live=false) are
      // seeded for the homepage roadmap grid but must not inflate the public
      // stat. Their lessons don't exist yet, so the lesson/hour sums are
      // unaffected and don't need the same guard.
      supabase.from("courses").select("slug").eq("is_live", true),
      supabase.from("lessons").select("estimated_minutes"),
    ]);

    if (coursesRes.error || lessonsRes.error) return ACADEMY_FALLBACK;

    const courses = (coursesRes.data ?? []).filter(
      (c) => !String(c.slug).startsWith(RESERVED_PREFIX)
    ).length;
    const lessonsRows = lessonsRes.data ?? [];
    const lessons = lessonsRows.length;
    const totalMinutes = lessonsRows.reduce(
      (sum, l) => sum + (l.estimated_minutes ?? 0),
      0
    );

    return { courses, lessons, videoHours: computeVideoHours(totalMinutes) };
  } catch {
    return ACADEMY_FALLBACK;
  }
}
