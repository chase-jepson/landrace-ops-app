import "server-only";

import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Page-level gate for a product behind a feature flag. When the flag is off,
 * only admins get in; everyone else gets a 404.
 *
 * middleware.ts applies the same rule first. This check is the one that
 * counts, so a page must not depend on middleware alone.
 */
export async function requireFeature(key: string): Promise<void> {
  if (await isFeatureEnabled(key)) return;

  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) notFound();

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profile?.role !== "admin") notFound();
}
