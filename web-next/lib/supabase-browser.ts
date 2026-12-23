import { createBrowserClient as createSsrBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

// Supabase wrapper for client components. Anon key only, no cookie plumbing —
// the browser already sends Supabase's session cookie automatically. See
// supabase-server.ts for the full wrapper map (review L-8 web-next).

export function createBrowserClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY, check web-next/.env.local"
    );
  }
  return createSsrBrowserClient(url, anonKey);
}
