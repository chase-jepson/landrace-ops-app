"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  name: z.string().trim().min(1, "Org name must not be blank.").max(120).optional(),
  overdue_days: z
    .number()
    .int()
    .min(1, "overdue_days must be at least 1.")
    .max(365, "overdue_days must be at most 365.")
    .optional()
});

export async function updateOrgSettingsAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const rawName = formData.get("name");
  const rawOverdueDays = formData.get("overdue_days");

  const parsed = schema.safeParse({
    name: rawName ? String(rawName) : undefined,
    overdue_days: rawOverdueDays ? Number(rawOverdueDays) : undefined
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  const { name, overdue_days } = parsed.data;

  // At least one field must be present
  if (name === undefined && overdue_days === undefined) {
    return { ok: false, error: "Provide at least one field to update." };
  }

  const ctx = await requireOrgAdmin();

  const supabase = createServiceRoleClient();

  const patch: Record<string, unknown> = {};
  if (name !== undefined) patch.name = name;
  if (overdue_days !== undefined) patch.overdue_days = overdue_days;

  const { error: updateErr } = await supabase
    .from("organizations")
    .update(patch)
    .eq("id", ctx.org.id);
  if (updateErr) {
    return { ok: false, error: "Could not update organization settings. Try again." };
  }

  return { ok: true };
}
