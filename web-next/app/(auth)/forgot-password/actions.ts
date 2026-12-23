"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";

export interface ForgotPasswordState {
  ok: boolean;
  /** Echoed back so the success state can deep-link to /auth/reset-password
   *  with the email prefilled. We only do this on success, so it doesn't
   *  expose anything the user didn't just type into this form. */
  email?: string;
  error?: string;
  fieldErrors?: { email?: string };
}

const schema = z.object({
  email: z.string().trim().email("Enter a valid email address.")
});

export async function forgotPasswordAction(
  _prev: ForgotPasswordState | undefined,
  formData: FormData
): Promise<ForgotPasswordState> {
  const parsed = schema.safeParse({ email: formData.get("email") });
  if (!parsed.success) {
    const fieldErrors: ForgotPasswordState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      if (issue.path[0] === "email") fieldErrors.email = issue.message;
    }
    return { ok: false, fieldErrors };
  }

  // Use service-role to call generateLink. Whether or not the email
  // actually exists in auth.users, we always return ok=true so the
  // form doesn't leak which addresses are registered.
  const supabase = createServiceRoleClient();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://landraceops.com";
  const redirectTo = `${siteUrl}/auth/reset-password`;

  // resetPasswordForEmail sends Supabase's "Reset Password" template,
  // which we override with branded HTML in the dashboard. The link
  // lands on /auth/reset-password with an access token in the URL
  // fragment that the page consumes via the JS client.
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo
  });

  return { ok: true, email: parsed.data.email };
}
