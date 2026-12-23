// Shared Supabase service-role client factory for admin-only Edge Functions.
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are auto-injected into the Edge
// Function runtime by Supabase (no Vault wiring needed for these two — see
// 33-13 for RESEND_API_KEY which DOES go through Vault).
//
// This client bypasses RLS intentionally. Per D-11, service_role is reserved
// for Edge Functions only — never embed it in Next.js or FastAPI runtime.
// Reused by admin-alerts (this plan) and stripe-reconcile (33-12).

import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2.104.0";

export function createServiceRoleClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
