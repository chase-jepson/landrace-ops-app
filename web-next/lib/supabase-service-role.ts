import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client. Bypasses RLS. Use only for admin operations
 * that cannot be performed with the anon/user-bound client, e.g.
 * supabase.auth.admin.inviteUserByEmail.
 *
 * Never expose this client or its key to the browser. The CI guard
 * `assert_admin_isolation.ts` enforces this — every importer of this module
 * must sit behind a `server-only` boundary.
 *
 * Distinct from supabase-server.ts because the service-role key bypasses RLS
 * entirely; the cookie-bound server client is the right choice 99% of the
 * time. See supabase-server.ts for the full wrapper map (review L-8 web-next).
 */
export function createServiceRoleClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY, check web-next/.env.local"
    );
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}
