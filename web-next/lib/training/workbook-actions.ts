"use server";

import { createServerClient } from "@/lib/supabase-server";
import type { WorkbookResponseValue } from "./workbook-queries";

export type SaveWorkbookResponseResult =
  | { ok: true }
  | { ok: false; reason: "unauthenticated" | "invalid_prompt" | "invalid_payload" | "error" };

function validatePayload(
  response: unknown,
  promptType: string
): response is WorkbookResponseValue {
  if (typeof response !== "object" || response === null) return false;
  const r = response as { kind?: unknown; value?: unknown };
  if (promptType === "text_long" || promptType === "text_short") {
    return r.kind === "text" && typeof r.value === "string";
  }
  if (promptType === "multi_select") {
    return (
      r.kind === "multi" &&
      Array.isArray(r.value) &&
      r.value.every((v) => typeof v === "string")
    );
  }
  if (promptType === "scale_1_5") {
    return (
      r.kind === "scale" &&
      typeof r.value === "number" &&
      Number.isInteger(r.value) &&
      r.value >= 1 &&
      r.value <= 5
    );
  }
  return false;
}

/**
 * Upsert a single workbook response for the signed-in user. The
 * workbook_responses table uses (user_id, prompt_id) as composite PK so
 * subsequent saves to the same prompt update in place.
 *
 * Validates payload shape against the prompt's declared type before
 * writing so a stale or malformed client cannot poison the row.
 */
export async function saveWorkbookResponse(args: {
  promptId: string;
  response: WorkbookResponseValue;
}): Promise<SaveWorkbookResponseResult> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "unauthenticated" };

  const { data: prompt } = await supabase
    .from("workbook_prompts")
    .select("prompt_type")
    .eq("id", args.promptId)
    .maybeSingle();
  if (!prompt) return { ok: false, reason: "invalid_prompt" };

  if (!validatePayload(args.response, prompt.prompt_type)) {
    return { ok: false, reason: "invalid_payload" };
  }

  const { error } = await supabase
    .from("workbook_responses")
    .upsert(
      {
        user_id: user.id,
        prompt_id: args.promptId,
        response: args.response,
        updated_at: new Date().toISOString()
      },
      { onConflict: "user_id,prompt_id" }
    );

  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "23503") return { ok: false, reason: "invalid_prompt" };
    return { ok: false, reason: "error" };
  }
  return { ok: true };
}
