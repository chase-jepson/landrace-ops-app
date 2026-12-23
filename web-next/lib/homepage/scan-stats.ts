import { DIMENSION_ORDER } from "@/lib/compare/report";

// The "8" is sourced from the rubric so it auto-syncs if the dimension set
// changes. "10" (nearest competitors) and "1" (action plan) are fixed product
// constants - they do not vary per visit.
export const SCAN_STATS = {
  dimensions: DIMENSION_ORDER.length,
  nearestCompetitors: 10,
  actionPlans: 1,
} as const;
