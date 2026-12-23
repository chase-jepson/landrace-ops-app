"use server";

import { createServerClient } from "@/lib/supabase-server";

export type MarkSectionResult =
  | { ok: true }
  | { ok: false; reason: "unauthenticated" | "invalid_section" | "error" };

/**
 * Mark a single section of a lesson complete for the signed-in user.
 *
 * Idempotent: composite primary key (user_id, lesson_slug, section_slug)
 * with `on conflict do nothing` semantics handled by ignoring the
 * duplicate-key error.
 *
 * No-op when anonymous.
 *
 * pre-validate the (lesson_slug, section_slug) pair against
 * `lesson_section_videos` before inserting. The composite FK from
 * 20260503000300 enforces the same invariant at the schema layer, but a
 * raw FK violation surfaces as a 23503 error that previously propagated
 * past the action's 23505-only catch and turned into a 500 in the
 * client. Returning a typed result keeps the failure shape clean and lets
 * callers distinguish "you sent a bad slug" from "the database broke".
 */
export async function markSectionComplete(args: {
  lessonSlug: string;
  sectionSlug: string;
}): Promise<MarkSectionResult> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "unauthenticated" };

  // validate the slug pair exists before insert. This turns
  // an arbitrary-slug post into a clean { ok: false, reason: "invalid_section" }
  // instead of an unhandled FK violation. Cheap lookup — the table is small
  // and indexed on (lesson_slug, section_slug) per migration 20260427203604.
  const { data: section } = await supabase
    .from("lesson_section_videos")
    .select("lesson_slug")
    .eq("lesson_slug", args.lessonSlug)
    .eq("section_slug", args.sectionSlug)
    .maybeSingle();
  if (!section) return { ok: false, reason: "invalid_section" };

  const { error } = await supabase
    .from("lesson_section_completions")
    .insert({
      user_id: user.id,
      lesson_slug: args.lessonSlug,
      section_slug: args.sectionSlug
    });

  if (error) {
    const code = (error as { code?: string }).code;
    // 23505 = unique violation, idempotency guarantee.
    if (code === "23505") return { ok: true };
    // 23503 = foreign key violation. The pre-flight SELECT above should
    // have caught the bad-slug case; reaching here means a race (the
    // section was deleted between SELECT and INSERT) or another constraint.
    // Either way, surface it as invalid_section, not a 500.
    if (code === "23503") return { ok: false, reason: "invalid_section" };
    return { ok: false, reason: "error" };
  }

  return { ok: true };
}
