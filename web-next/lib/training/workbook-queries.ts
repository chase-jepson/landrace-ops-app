import { createServerClient } from "@/lib/supabase-server";

export type WorkbookPromptType = "text_long" | "text_short" | "multi_select" | "scale_1_5";

export interface WorkbookPrompt {
  id: string;
  lessonId: string;
  order: number;
  promptType: WorkbookPromptType;
  promptMd: string;
  helperMd: string | null;
  options: string[] | null;
}

export interface WorkbookResponse {
  promptId: string;
  response: WorkbookResponseValue;
  updatedAt: string;
}

export type WorkbookResponseValue =
  | { kind: "text"; value: string }
  | { kind: "multi"; value: string[] }
  | { kind: "scale"; value: number };

interface PromptRow {
  id: string;
  lesson_id: string;
  order: number;
  prompt_type: WorkbookPromptType;
  prompt_md: string;
  helper_md: string | null;
  options: string[] | null;
}

interface ResponseRow {
  prompt_id: string;
  response: WorkbookResponseValue;
  updated_at: string;
}

function toPrompt(row: PromptRow): WorkbookPrompt {
  return {
    id: row.id,
    lessonId: row.lesson_id,
    order: row.order,
    promptType: row.prompt_type,
    promptMd: row.prompt_md,
    helperMd: row.helper_md,
    options: row.options
  };
}

export async function listWorkbookPromptsForLesson(lessonId: string): Promise<WorkbookPrompt[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("workbook_prompts")
    .select("id, lesson_id, order, prompt_type, prompt_md, helper_md, options")
    .eq("lesson_id", lessonId)
    .order("order");
  if (error) throw error;
  return ((data ?? []) as PromptRow[]).map(toPrompt);
}

export async function listWorkbookPromptsForCourse(courseId: string): Promise<{
  promptsByLessonId: Map<string, WorkbookPrompt[]>;
  totalCount: number;
}> {
  const supabase = await createServerClient();
  const { data: lessons } = await supabase
    .from("lessons")
    .select("id")
    .eq("course_id", courseId);
  const lessonIds = (lessons ?? []).map((l: { id: string }) => l.id);
  if (lessonIds.length === 0) {
    return { promptsByLessonId: new Map(), totalCount: 0 };
  }

  const { data, error } = await supabase
    .from("workbook_prompts")
    .select("id, lesson_id, order, prompt_type, prompt_md, helper_md, options")
    .in("lesson_id", lessonIds)
    .order("order");
  if (error) throw error;

  const rows = ((data ?? []) as PromptRow[]).map(toPrompt);
  const promptsByLessonId = new Map<string, WorkbookPrompt[]>();
  for (const p of rows) {
    const list = promptsByLessonId.get(p.lessonId) ?? [];
    list.push(p);
    promptsByLessonId.set(p.lessonId, list);
  }
  return { promptsByLessonId, totalCount: rows.length };
}

/**
 * Return the signed-in user's saved responses keyed by prompt id. Empty
 * map for anonymous users.
 */
export async function getWorkbookResponsesForPrompts(
  promptIds: string[]
): Promise<Map<string, WorkbookResponse>> {
  if (promptIds.length === 0) return new Map();
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Map();

  const { data, error } = await supabase
    .from("workbook_responses")
    .select("prompt_id, response, updated_at")
    .eq("user_id", user.id)
    .in("prompt_id", promptIds);
  if (error) throw error;

  const out = new Map<string, WorkbookResponse>();
  for (const r of (data ?? []) as ResponseRow[]) {
    out.set(r.prompt_id, {
      promptId: r.prompt_id,
      response: r.response,
      updatedAt: r.updated_at
    });
  }
  return out;
}
