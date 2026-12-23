import { cache } from "react";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Read a feature flag from public.feature_flags. Per-request memoized via React cache().
 *
 * The flag table stores `value jsonb`. Boolean flags are written as `true::jsonb` or
 * `false::jsonb`. Default behaviour for missing keys is `false` (deny by default).
 */
export const isFeatureEnabled = cache(async (key: string): Promise<boolean> => {
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("feature_flags")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  // value is jsonb; `'true'::jsonb` deserialises to JS `true` and `'false'::jsonb` to `false`.
  return data?.value === true;
});
