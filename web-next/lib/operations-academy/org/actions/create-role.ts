"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  name: z.string().trim().min(1, "Role name is required.").max(120),
  course_ids: z.array(z.string().min(1))
});

/**
 * Derive a URL-safe slug from a human-readable name. "Floor Lead" → "floor-lead".
 * Strips non-alphanumeric characters, collapses whitespace + hyphens.
 */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/[\s-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function createRoleAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const courseIds = formData.getAll("course_ids").map((v) => String(v)).filter(Boolean);
  const parsed = schema.safeParse({
    name: formData.get("name"),
    course_ids: courseIds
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
  const { name, course_ids } = parsed.data;

  const baseSlug = slugify(name);
  if (!baseSlug) {
    return { ok: false, error: "Pick a role name with at least one letter or number.", fieldErrors: { name: "Pick a role name with at least one letter or number." } };
  }

  const supabase = createServiceRoleClient();

  // Find a unique slug by suffixing -2, -3, ... if base is taken.
  const { data: existingSlugs } = await supabase
    .from("organization_roles")
    .select("slug")
    .eq("org_id", ctx.org.id)
    .ilike("slug", `${baseSlug}%`);
  const taken = new Set((existingSlugs ?? []).map((r: { slug: string }) => r.slug));
  let slug = baseSlug;
  let suffix = 2;
  while (taken.has(slug)) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  // Validate all course_ids exist
  if (course_ids.length > 0) {
    const { data: validCourses } = await supabase
      .from("courses")
      .select("id")
      .in("id", course_ids);
    if (!validCourses || validCourses.length !== course_ids.length) {
      return { ok: false, error: "One or more course IDs are invalid." };
    }
  }

  // Insert the role
  const { data: roleRow, error: roleErr } = await supabase
    .from("organization_roles")
    .insert({ org_id: ctx.org.id, name, slug, is_default: false })
    .select("id")
    .single();
  if (roleErr || !roleRow) {
    return { ok: false, error: "Could not create role. Try again." };
  }

  const roleId = (roleRow as { id: string }).id;

  // Insert course mappings if any
  if (course_ids.length > 0) {
    const mappingRows = course_ids.map((courseId) => ({
      org_id: ctx.org.id,
      role_id: roleId,
      course_id: courseId
    }));
    const { error: mappingErr } = await supabase
      .from("organization_role_required_courses")
      .insert(mappingRows);
    if (mappingErr) {
      return { ok: false, error: "Role created but required courses failed to save. Contact support." };
    }
  }

  return { ok: true };
}
