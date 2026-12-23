import { createServerClient as createSsrServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";

/**
 * Creates a Supabase client for use in Next.js middleware.
 * Forwards cookie mutations through the NextResponse so session refreshes
 * are written back to the client on every request.
 *
 * Per @supabase/ssr v0.10+ cache-safety pattern:
 *   when session cookies are written, set cache-control: private, no-store
 *   so CDNs (including Cloudflare) do not cache a response carrying another user's
 *   session cookie.
 *
 * Distinct from supabase-server.ts because middleware runs BEFORE the route
 * handler and must thread cookies through NextRequest/NextResponse rather than
 * next/headers cookies(). See supabase-server.ts for the full wrapper map
 * (review L-8 web-next).
 */
export function createSupabaseMiddlewareClient(
  request: NextRequest,
  response: NextResponse
): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY"
    );
  }

  return createSsrServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        if (cookiesToSet.length === 0) return;
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
        // CDN cache-safety: any response that sets a session cookie MUST be private + no-store.
        response.headers.set("cache-control", "private, no-store");
      }
    }
  });
}
