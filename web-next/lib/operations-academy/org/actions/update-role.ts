"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  role_id: z.string().min(1, "role_id is required."),
  // Slug is immutable — never updated, not accepted as input
  name: z.string().trim().min(1).max(120).optional(),
  course_ids: z.array(z.string().min(1)).optional()
});

export async function updateRoleAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const rawCourseIds = formData.getAll("course_ids").map((v) => String(v)).filter(Boolean);
  const hasCourseIds = formData.has("course_ids");
  const parsed = schema.safeParse({
    role_id: formData.get("role_id"),
    name: formData.get("name") ? String(formData.get("name")) : undefined,
    course_ids: hasCourseIds ? rawCourseIds : undefined
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  const ctx = await requireOrgAdmin();
  const { role_id, name, course_ids } = parsed.data;

  const supabase = createServiceRoleClient();

  // Verify role belongs to caller's org
  const { data: roleRow } = await supabase
    .from("organization_roles")
    .select("id, slug, is_default")
    .eq("org_id", ctx.org.id)
    .eq("id", role_id)
    .maybeSingle();
  if (!roleRow) {
    return { ok: false, error: "Role not found in your organization." };
  }

  // Validate course_ids if provided
  if (course_ids && course_ids.length > 0) {
    const { data: validCourses } = await supabase
      .from("courses")
      .select("id")
      .in("id", course_ids);
    if (!validCourses || validCourses.length !== course_ids.length) {
      return { ok: false, error: "One or more course IDs are invalid." };
    }
  }

  // Update name if provided (default-role names ARE editable; slug is immutable)
  if (name) {
    const { error: updateErr } = await supabase
      .from("organization_roles")
      .update({ name })
      .eq("org_id", ctx.org.id)
      .eq("id", role_id);
    if (updateErr) {
      return { ok: false, error: "Could not update role name. Try again." };
    }
  }

  // Replace course mappings if provided
  if (course_ids !== undefined) {
    const { error: deleteErr } = await supabase
      .from("organization_role_required_courses")
      .delete()
      .eq("role_id", role_id);
    if (deleteErr) {
      return { ok: false, error: "Could not update required courses. Try again." };
    }

    if (course_ids.length > 0) {
      const mappingRows = course_ids.map((courseId) => ({
        org_id: ctx.org.id,
        role_id,
        course_id: courseId
      }));
      const { error: insertErr } = await supabase
        .from("organization_role_required_courses")
        .insert(mappingRows);
      if (insertErr) {
        return { ok: false, error: "Could not save required courses. Try again." };
      }
    }
  }

  return { ok: true };
}
