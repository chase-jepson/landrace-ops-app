import { createServerClient as createSsrServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

// -----------------------------------------------------------------------------
// Supabase wrapper map (review L-8 web-next; legacy lib/supabase/{client,server}
// re-export path was deleted, the four remaining wrappers each cover a distinct
// runtime context and are NOT consolidatable):
//
//   - supabase-browser.ts        : client components. anon key, no cookies, runs in the browser.
//   - supabase-server.ts (THIS)  : RSC + server actions + route handlers. anon key, reads/writes
//                                  the request's session cookies via next/headers cookies().
//   - supabase-middleware.ts     : middleware.ts only. anon key, threads cookie mutations through
//                                  the NextResponse so session refresh writes back to the client.
//   - supabase-service-role.ts   : admin-only writes that must bypass RLS. Service-role key,
//                                  no session, server-only. Never imported from a client component.
//
// If you're unsure which one to use: server actions / RSC / route handlers → THIS file.
// -----------------------------------------------------------------------------

export async function createServerClient(): Promise<SupabaseClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY, check web-next/.env.local"
    );
  }
  const cookieStore = await cookies();
  return createSsrServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        // Server Components call setAll via mutations (Server Actions / Route Handlers).
        // Ignoring the setAll call in pure RSC context is safe per @supabase/ssr guidance -
        // session refresh happens in middleware, not here. If invoked from a Server Action,
        // Next.js allows cookie mutations.
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Silently ignore: called from RSC where cookies() is read-only.
          // The middleware session-refresh path handles token rotation.
        }
      }
    }
  });
}
