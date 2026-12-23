import { createServerClient } from "@/lib/supabase-server";

// #356: data source for the homepage Market Scan map.
//
// Fetched server-side (like getHomepageCourses / getAcademyStats) so the dots
// ship in the page HTML - no client round-trip, no FastAPI hop. Privacy is
// enforced here: we select ONLY id + coordinates + score. The dispensary NAME
// never leaves the server, so the map literally cannot leak it (#356 / #357).

// Data bbox: which dispensaries to FETCH (Long Beach, pre-scored in #357).
// Kept wide enough to include every scored LB dot; the view below frames a
// subset of this area. Tweak alongside the scoring batch's --bbox.
export const HOMEPAGE_MAP_BBOX = {
  latMin: 33.74,
  lonMin: -118.22,
  latMax: 33.85,
  lonMax: -118.10,
} as const;

// Locked map VIEW (what gets framed). Decoupled from the data bbox: the center
// is pushed SOUTH of the dot cluster (dots sit ~33.77-33.82) so the Pacific
// shows along the bottom of the frame, with the
// scored dots filling the upper portion.
export const HOMEPAGE_MAP_VIEW = {
  center: [33.775, -118.16] as [number, number],
  zoom: 13,
} as const;

export interface ScoredDot {
  id: string;
  lat: number;
  lon: number;
  score: number;
}

/**
 * Scored dispensaries inside the homepage viewport. No names - only the data
 * the map renders (a dot + its number). Returns [] on error so the act degrades
 * to an empty map rather than throwing.
 */
export async function getScoredDispensaries(): Promise<ScoredDot[]> {
  try {
    const supabase = await createServerClient();
    const { latMin, lonMin, latMax, lonMax } = HOMEPAGE_MAP_BBOX;
    const { data, error } = await supabase
      .from("dispensaries")
      .select("id, latitude, longitude, last_score")
      .not("last_score", "is", null)
      .gte("latitude", latMin)
      .lte("latitude", latMax)
      .gte("longitude", lonMin)
      .lte("longitude", lonMax);

    if (error || !data) return [];

    return data
      .filter(
        (d): d is { id: string; latitude: number; longitude: number; last_score: number } =>
          d.latitude !== null && d.longitude !== null && d.last_score !== null
      )
      .map((d) => ({
        id: d.id,
        lat: d.latitude,
        lon: d.longitude,
        score: d.last_score,
      }));
  } catch {
    return [];
  }
}
