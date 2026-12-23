import { createServerClient } from "@/lib/supabase-server";

export interface SectionVideo {
  sectionSlug: string;
  sectionIndex: number;
  sectionHeading: string;
  takeaways: string[];
  slideBullets: string[];
  videoUrl: string;
  captionsUrl: string;
  posterUrl: string;
  durationMs: number;
}

/**
 * Returns videos for a lesson, ordered by section_index. Empty array if
 * the lesson has no videos generated yet (caller falls back to prose).
 */
export async function listSectionVideosForLesson(lessonSlug: string): Promise<SectionVideo[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lesson_section_videos")
    .select(
      "section_slug, section_index, section_heading, takeaways, slide_bullets, video_key, captions_key, poster_key, duration_ms"
    )
    .eq("lesson_slug", lessonSlug)
    .order("section_index", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    sectionSlug: row.section_slug,
    sectionIndex: row.section_index,
    sectionHeading: row.section_heading,
    takeaways: row.takeaways,
    slideBullets: row.slide_bullets,
    videoUrl: mediaPath(row.video_key),
    captionsUrl: mediaPath(row.captions_key),
    posterUrl: mediaPath(row.poster_key),
    durationMs: row.duration_ms
  }));
}

/** The media route checks access, then sends the browser to a signed link. */
function mediaPath(key: string): string {
  return `/api/training/media/${key}`;
}

/**
 * Returns the set of completed section slugs for the signed-in user on
 * the given lesson. Empty set when anonymous.
 */
export async function getCompletedSectionSlugs(lessonSlug: string): Promise<Set<string>> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Set();

  const { data, error } = await supabase
    .from("lesson_section_completions")
    .select("section_slug")
    .eq("user_id", user.id)
    .eq("lesson_slug", lessonSlug);
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.section_slug));
}
