import type { CourseWithStats } from "@/lib/training/types";

/**
 * Canonical column order for course matrix views (required-training and
 * reports). Ordering: Core → role tracks (FOH → BOH → Manager → Buyer →
 * Ops Leader) → electives. Courses not in this list land at the end and
 * keep their existing relative order so newly added courses don't
 * disappear from the UI.
 */
export const COURSE_COLUMN_ORDER: readonly string[] = [
  "core-cannabis",
  "role-front-of-house",
  "role-back-of-house",
  "role-manager",
  "role-buyer",
  "role-operations-leader",
  "elective-product-expertise",
  "elective-compliance-mastery",
  "elective-advanced-retail",
  "elective-financial-acumen",
  "elective-opening-dispensary",
  "elective-loyalty-programs",
  "elective-discount-optimization",
  "elective-retail-data",
  "elective-digital-commerce",
  "elective-delivery-operations"
];

export function sortCoursesForMatrix(courses: CourseWithStats[]): CourseWithStats[] {
  const indexBySlug = new Map(COURSE_COLUMN_ORDER.map((slug, i) => [slug, i]));
  const fallback = COURSE_COLUMN_ORDER.length;
  return [...courses].sort((a, b) => {
    const ia = indexBySlug.get(a.slug) ?? fallback;
    const ib = indexBySlug.get(b.slug) ?? fallback;
    return ia - ib;
  });
}
