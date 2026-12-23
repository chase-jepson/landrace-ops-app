"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  name: z.string().trim().min(1, "Store name is required.").max(120)
});

export async function createStoreAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const parsed = schema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  const ctx = await requireOrgAdmin();
  const { name } = parsed.data;

  const supabase = createServiceRoleClient();

  // Invariant: name unique within org
  const { data: existing } = await supabase
    .from("organization_stores")
    .select("id")
    .eq("org_id", ctx.org.id)
    .eq("name", name)
    .maybeSingle();
  if (existing) {
    return { ok: false, error: `A store named "${name}" already exists in your organization.` };
  }

  const { error: insertErr } = await supabase
    .from("organization_stores")
    .insert({ org_id: ctx.org.id, name });
  if (insertErr) {
    return { ok: false, error: "Could not create store. Try again." };
  }

  return { ok: true };
}
