"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase-server";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { emitEventServer } from "@/lib/telemetry-server";
import { signUpSchema } from "@/lib/validation/auth";
import { withNext } from "@/lib/auth/safe-next";
import type { AuthActionState } from "../signin/actions";

export async function signUpAction(
  _prev: AuthActionState | undefined,
  formData: FormData
): Promise<AuthActionState> {
  // consult the disable_new_signups flag
  // before doing any DB work. Admins flip this during abuse incidents.
  if (await isFeatureEnabled("disable_new_signups")) {
    return {
      ok: false,
      error: "New signups are temporarily disabled. Try again later."
    };
  }

  const parsed = signUpSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    const fieldErrors: AuthActionState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === "email" || key === "password") {
        fieldErrors[key] = issue.message;
      }
    }
    return { ok: false, fieldErrors };
  }

  const headersList = await headers();
  const origin = headersList.get("origin") ?? "http://localhost:3000";
  // #345: carry the validated return-to through the email-verify round trip on
  // the callback URL, so the post-confirm /auth/callback lands the user where
  // they were gated.
  const next = formData.get("next") as string | null;
  const supabase = await createServerClient();
  const result = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${origin}${withNext("/auth/callback", next)}`,
    },
  });

  if (result.error) {
    return {
      ok: false,
      error: "Could not create account. Try a different email.",
    };
  }

  // Phase 33-10: emit signup event. user_id is the freshly-minted Supabase
  // user; the email-verify step lives at /verify and emits verify_email
  // separately when the auth callback completes. emitEventServer swallows
  // its own errors so a telemetry hiccup can't block the redirect.
  await emitEventServer({
    event_type: "signup",
    user_id: result.data?.user?.id ?? null,
    properties: { method: "password" },
  });

  redirect("/verify");
}
