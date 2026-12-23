"use server";

import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase-server";
import { emitEventServer } from "@/lib/telemetry-server";
import { signInSchema } from "@/lib/validation/auth";
import { safeNext } from "@/lib/auth/safe-next";

export type AuthActionState = {
  ok: boolean;
  error?: string;
  fieldErrors?: { email?: string; password?: string };
};

export async function signInAction(
  _prev: AuthActionState | undefined,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = signInSchema.safeParse({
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

  const supabase = await createServerClient();
  const result = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (result.error) {
    return { ok: false, error: "Email or password is incorrect" };
  }

  // Phase 33-10: emit login event before redirecting. The user_id is now
  // available from the freshly-issued session; landraceops_sid cookie was
  // stamped by middleware on the GET /signin that preceded this action.
  // emitEventServer is fire-and-forget at the policy level (swallows errors)
  // so this can't block the redirect.
  await emitEventServer({
    event_type: "login",
    user_id: result.data?.user?.id ?? null,
    properties: { method: "password" },
  });

  // #345: return the user to where they were gated (validated same-origin
  // path), else home.
  redirect(safeNext(formData.get("next") as string | null) ?? "/");
}
