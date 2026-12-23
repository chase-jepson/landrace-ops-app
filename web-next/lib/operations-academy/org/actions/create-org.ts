"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createServerClient } from "@/lib/supabase-server";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import type { ActionResult } from "../types";

const schema = z.object({
  name: z.string().trim().min(1, "Pick a name for your organization.").max(120),
  store_names: z
    .array(z.string().trim().min(1, "Store name cannot be empty.").max(120))
    .min(1, "Add at least one store.")
    .max(50, "Too many stores at once.")
});

export async function createOrgAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const storeNames = formData.getAll("store_names").map((v) => String(v)).filter(Boolean);
  const parsed = schema.safeParse({
    name: formData.get("name"),
    store_names: storeNames
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] === "store_names" ? "stores" : String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  // Authenticate via the user-bound client (this reads the session cookie).
  const userClient = await createServerClient();
  const {
    data: { user }
  } = await userClient.auth.getUser();
  if (!user) {
    return { ok: false, error: "Please sign in again." };
  }

  // All writes go through the service-role client. RLS on these tables is
  // shaped for member/admin reads — it does not include an INSERT policy for
  // org creation (a user can't be an admin of an org that does not yet exist).
  // The user has already been authenticated above, so the service-role write
  // is safe and targeted.
  const supabase = createServiceRoleClient();

  const { data: existing } = await supabase
    .from("organization_admins")
    .select("org_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (existing) {
    return { ok: false, error: "You are already an admin of an organization." };
  }

  // Create org
  const { data: orgRow, error: orgErr } = await supabase
    .from("organizations")
    .insert({ name: parsed.data.name })
    .select("id")
    .single();
  if (orgErr || !orgRow) {
    return { ok: false, error: orgErr?.message ?? "Could not create organization. Try again." };
  }
  const orgId = (orgRow as { id: string }).id;

  // Admin row
  const { error: adminErr } = await supabase
    .from("organization_admins")
    .insert({ org_id: orgId, user_id: user.id });
  if (adminErr) {
    return { ok: false, error: "Organization created but admin role failed. Contact support." };
  }

  // Stores
  const storeRows = parsed.data.store_names.map((name) => ({ org_id: orgId, name }));
  const { error: storeErr } = await supabase.from("organization_stores").insert(storeRows);
  if (storeErr) {
    return { ok: false, error: "Could not save stores. Contact support." };
  }

  // Seed default roles + matrix
  const { error: seedErr } = await supabase.rpc("seed_org_default_roles", { p_org_id: orgId });
  if (seedErr) {
    return { ok: false, error: "Default roles failed to seed. Contact support." };
  }

  redirect("/operations-academy/manage/team-members");
}
