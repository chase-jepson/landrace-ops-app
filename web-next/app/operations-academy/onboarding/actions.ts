"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createServerClient } from "@/lib/supabase-server";
import { safeNext } from "@/lib/auth/safe-next";

/**
 * Plan 30-04 -- submit role onboarding action.
 *
 * Follows the Phase 29 AuthActionState convention (shipped in the email signin
 * action): Zod-validate, return {ok:false, fieldErrors} on invalid input,
 * return {ok:false, error} on Supabase failure, redirect on success.
 *
 * Important contract notes:
 * - UPDATEs the existing profile row (the row already exists thanks to the
 *   handle_new_user trigger shipped in Phase 29). Never INSERT or upsert.
 * - Asserts identity server-side with the authoritative auth lookup
 *   (T-30-04-04). Reading the raw session is forbidden. Client cannot
 *   supply an id.
 * - VALID_ROLES is a hard allowlist (T-30-04-03). Labels live in
 *   the role picker component -- this action only knows the slugs.
 * - Redirects to /operations-academy (the fused training landing/dashboard,
 *   per D-38); the separate dashboard route does NOT exist.
 */
export type OnboardingActionState = {
  ok: boolean;
  error?: string;
  fieldErrors?: { display_name?: string; role_slug?: string };
};

const schema = z.object({
  display_name: z
    .string()
    .trim()
    .min(1, "Add a display name for your certificate.")
    .max(80, "Keep your display name under 80 characters."),
  role_slug: z.string().min(1, "Pick a role or choose 'Not in the industry'.")
});

const VALID_ROLES = new Set([
  "budtender",
  "compliance-manager",
  "store-manager-gm",
  "not-in-industry"
]);

export async function submitRoleAction(
  _prev: OnboardingActionState | undefined,
  formData: FormData
): Promise<OnboardingActionState> {
  const parsed = schema.safeParse({
    display_name: formData.get("display_name"),
    role_slug: formData.get("role_slug")
  });

  if (!parsed.success) {
    const fieldErrors: OnboardingActionState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === "display_name" || key === "role_slug") {
        fieldErrors[key] = issue.message;
      }
    }
    return { ok: false, fieldErrors };
  }

  if (!VALID_ROLES.has(parsed.data.role_slug)) {
    return { ok: false, fieldErrors: { role_slug: "Unknown role." } };
  }

  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Session expired, please sign in again." };
  }

  const notInIndustry = parsed.data.role_slug === "not-in-industry";
  const { error } = await supabase
    .from("user_profiles")
    .update({
      display_name: parsed.data.display_name,
      role_slug: notInIndustry ? null : parsed.data.role_slug,
      not_in_industry: notInIndustry
    })
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: "Could not save your role, try again." };
  }

  // #345: land on the gated page they came from, else the Academy home.
  redirect(safeNext(formData.get("next") as string | null) ?? "/operations-academy");
}
