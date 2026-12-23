import { createServerClient } from "@/lib/supabase-server";

// #355: data source for the homepage Operations Academy "act" course grid.
//
// Unlike listCoursesWithStats (which powers the public Academy and is filtered
// to is_live=true), the homepage grid deliberately shows the WHOLE roadmap:
// every live course plus the coming-soon ones, badged. It pulls from the same
// courses table so adding/promoting a course updates the grid automatically,
// exactly like the live stat numbers.

export type CourseGroup = "core" | "track" | "elective" | "soon";

export interface HomepageCourse {
  slug: string;
  title: string;
  description: string;
  group: CourseGroup;
  isLive: boolean;
}

export interface HomepageCourseGroup {
  group: CourseGroup;
  label: string;
  courses: HomepageCourse[];
}

// Internal/test/reserved courses use the `__` slug prefix - never show them.
const RESERVED_PREFIX = "__";

// Role-track display order, matching the Academy landing page (front-line
// first, then leadership, then strategy). Tracks not listed sort to the end.
const ROLE_ORDER = [
  "front-of-house",
  "back-of-house",
  "manager",
  "buyer",
  "operations-leader",
];

const GROUP_LABEL: Record<CourseGroup, string> = {
  core: "Start here",
  track: "Role tracks",
  elective: "Electives",
  soon: "Coming soon",
};

// Render order of the groups in the grid.
const GROUP_ORDER: CourseGroup[] = ["core", "track", "elective", "soon"];

export interface HomepageCourseRow {
  slug: string;
  title: string;
  type: string;
  role_slug: string | null;
  description: string;
  is_live: boolean;
  order: number;
}

// Fallback so the act still renders something real-ish if the DB read fails,
// rather than an empty grid. Kept short; the live query overrides on success.
const COURSES_FALLBACK: HomepageCourse[] = [
  { slug: "core-cannabis", title: "Core Cannabis", description: "The prerequisite every dispensary employee starts with.", group: "core", isLive: true },
  { slug: "role-front-of-house", title: "Front of House", description: "The frontline curriculum for budtenders and receptionists.", group: "track", isLive: true },
  { slug: "elective-loyalty-programs", title: "Loyalty Programs", description: "Treating loyalty as a P&L line item, not a punch card.", group: "elective", isLive: true },
];

function roleSortIndex(roleSlug: string | null): number {
  if (!roleSlug) return 999;
  const i = ROLE_ORDER.indexOf(roleSlug);
  return i === -1 ? 999 : i;
}

function groupFor(row: HomepageCourseRow): CourseGroup {
  if (!row.is_live) return "soon";
  if (row.type === "core") return "core";
  if (row.type === "role") return "track";
  return "elective";
}

function toHomepageCourse(row: HomepageCourseRow): HomepageCourse {
  return {
    slug: row.slug,
    title: row.title,
    description: row.description,
    group: groupFor(row),
    isLive: row.is_live,
  };
}

// Within-group ordering: tracks by seat progression, everything else by title
// so the grid is stable and predictable as courses are added.
function sortWithinGroup(group: CourseGroup, courses: HomepageCourse[], rowBySlug: Map<string, HomepageCourseRow>): HomepageCourse[] {
  if (group === "track") {
    return [...courses].sort(
      (a, b) =>
        roleSortIndex(rowBySlug.get(a.slug)?.role_slug ?? null) -
        roleSortIndex(rowBySlug.get(b.slug)?.role_slug ?? null)
    );
  }
  return [...courses].sort((a, b) => a.title.localeCompare(b.title));
}

// Shape the grouped/ordered output from a flat course list (+ the role lookup
// for track ordering). Drops empty groups. Pure - no I/O - so it's unit-tested
// directly without a Supabase mock.
function toGroups(courses: HomepageCourse[], rowBySlug: Map<string, HomepageCourseRow>): HomepageCourseGroup[] {
  return GROUP_ORDER.map((group) => ({
    group,
    label: GROUP_LABEL[group],
    courses: sortWithinGroup(
      group,
      courses.filter((c) => c.group === group),
      rowBySlug
    ),
  })).filter((g) => g.courses.length > 0);
}

/**
 * Group + order raw course rows for the homepage grid. Exported for testing;
 * `getHomepageCourses` wraps this around the Supabase read. Reserved (`__`)
 * slugs are dropped here too as a defense in depth.
 */
export function buildCourseGroups(rows: HomepageCourseRow[]): HomepageCourseGroup[] {
  const filtered = rows.filter((r) => !String(r.slug).startsWith(RESERVED_PREFIX));
  const rowBySlug = new Map<string, HomepageCourseRow>();
  for (const r of filtered) rowBySlug.set(r.slug, r);
  return toGroups(filtered.map(toHomepageCourse), rowBySlug);
}

/**
 * Every non-reserved course (live + coming-soon), grouped + ordered for the
 * homepage Academy act grid. Falls back to a tiny static set on query error so
 * the act never renders empty.
 */
export async function getHomepageCourses(): Promise<HomepageCourseGroup[]> {
  try {
    const supabase = await createServerClient();
    const { data, error } = await supabase
      .from("courses")
      .select("slug, title, type, role_slug, description, is_live, order")
      .not("slug", "like", "\\_\\_%")
      .order("order");

    if (error || !data) {
      return toGroups(COURSES_FALLBACK, new Map());
    }
    return buildCourseGroups(data as HomepageCourseRow[]);
  } catch {
    return toGroups(COURSES_FALLBACK, new Map());
  }
}
