import type { ReactElement } from "react";
import {
  listWorkbookPromptsForLesson,
  getWorkbookResponsesForPrompts
} from "@/lib/training/workbook-queries";
import { createServerClient } from "@/lib/supabase-server";
import { WorkbookForm } from "./workbook-form";

interface WorkbookRailProps {
  lessonId: string;
  courseSlug: string;
}

/**
 * Server-rendered workbook rail. Fetches prompts for the lesson and the
 * signed-in user's saved responses. Returns null when the lesson has no
 * prompts so we skip rendering the rail entirely for non-workbook courses.
 *
 * Anonymous users see prompts but their answers do not persist. That's
 * fine for v1 — the autosave call is a no-op and the form shows a
 * sign-in nudge on first interaction.
 */
export async function WorkbookRail({ lessonId, courseSlug }: WorkbookRailProps): Promise<ReactElement | null> {
  const prompts = await listWorkbookPromptsForLesson(lessonId);
  if (prompts.length === 0) return null;

  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  const responses = await getWorkbookResponsesForPrompts(prompts.map((p) => p.id));

  return (
    <WorkbookForm
      prompts={prompts}
      initialResponses={Object.fromEntries(
        Array.from(responses.entries()).map(([id, r]) => [id, r.response])
      )}
      signedIn={!!user}
      courseSlug={courseSlug}
    />
  );
}
