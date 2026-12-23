"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase-server";
import { profileSchema } from "@/lib/validation/profile";
import { requireUser } from "@/lib/auth/require-user";
import { emitEventServer } from "@/lib/telemetry-server";

export type ProfileActionState = {
  ok: boolean;
  error?: string;
  fieldErrors?: {
    display_name?: string;
    theme?: string;
    home_dispensary_id?: string;
    catalog_default_view?: string;
    market_scan_default_view?: string;
  };
};

export async function updateProfileAction(
  _prev: ProfileActionState | undefined,
  formData: FormData
): Promise<ProfileActionState> {
  const user = await requireUser();

  const parsed = profileSchema.safeParse({
    display_name: formData.get("display_name"),
    theme: formData.get("theme"),
    home_dispensary_id: formData.get("home_dispensary_id"),
    catalog_default_view: formData.get("catalog_default_view"),
    market_scan_default_view: formData.get("market_scan_default_view"),
  });

  if (!parsed.success) {
    const fieldErrors: ProfileActionState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof NonNullable<ProfileActionState["fieldErrors"]>;
      fieldErrors[key] = issue.message;
    }
    return { ok: false, fieldErrors };
  }

  const supabase = await createServerClient();

  // RLS on user_profiles enforces NOT(role IS DISTINCT FROM <current role>)
  // in the UPDATE with_check clause. If `role` isn't included in the
  // upsert, Postgres still evaluates the proposed row's role against the
  // current row's role — admins (role='admin') hit the check because the
  // default role on insert is NULL. Read the current role and pass it
  // through unchanged so the with_check passes for everyone.
  const { data: existing } = await supabase
    .from("user_profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();
  const currentRole: string | null = existing?.role ?? null;

  const { error } = await supabase
    .from("user_profiles")
    .upsert(
      {
        user_id: user.id,
        display_name: parsed.data.display_name,
        theme: parsed.data.theme,
        home_dispensary_id: parsed.data.home_dispensary_id,
        catalog_default_view: parsed.data.catalog_default_view,
        market_scan_default_view: parsed.data.market_scan_default_view,
        role: currentRole,
      },
      { onConflict: "user_id" }
    );

  if (error) {
    return {
      ok: false,
      error: `Could not save profile: ${error.message}`,
    };
  }

  // Per D-14 (2026-04-21 amendment): canna_theme is NON-httpOnly so the
  // client ThemeContext can read it for hydration. Same reasoning for
  // the view-preference cookies, catalog_view + market_scan_view drive
  // the server-rendered default on the consumer pages.
  const cookieStore = await cookies();
  const cookieOpts = {
    httpOnly: false as const,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  };
  cookieStore.set("canna_theme", parsed.data.theme, cookieOpts);
  cookieStore.set("catalog_view", parsed.data.catalog_default_view, cookieOpts);
  cookieStore.set("market_scan_view", parsed.data.market_scan_default_view, cookieOpts);

  return { ok: true };
}

export async function signOutAction(): Promise<void> {
  const supabase = await createServerClient();
  // Read user_id BEFORE signOut so the emit carries provenance.
  const { data: { user } } = await supabase.auth.getUser();
  await supabase.auth.signOut();
  await emitEventServer({
    event_type: "logout",
    user_id: user?.id ?? null,
  });
  redirect("/signin");
}
