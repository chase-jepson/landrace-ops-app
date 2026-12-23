// Test-client factory for two-user RLS isolation tests.
// For unit/component tests: use mockServerClient below with vi.mock.
// For integration tests against a real Supabase: use createRealClient
// (needs SUPABASE_URL + SUPABASE_ANON_KEY env).
import type { SupabaseClient } from "@supabase/supabase-js";

export interface MockQueryResult<T> {
  data: T | null;
  error: { message: string; code?: string } | null;
}

export function mockServerClient(
  overrides: Partial<{
    user: { id: string } | null;
    from: (table: string) => unknown;
    rpc: (fn: string, args: unknown) => MockQueryResult<unknown>;
  }> = {},
) {
  return {
    auth: {
      getUser: async () => ({
        data: { user: overrides.user ?? null },
        error: null,
      }),
    },
    from:
      overrides.from ??
      (() => ({
        select: () => ({ eq: async () => ({ data: [], error: null }) }),
        insert: async () => ({ data: null, error: null }),
        upsert: async () => ({ data: null, error: null }),
      })),
    rpc: overrides.rpc ?? (async () => ({ data: [], error: null })),
  };
}

export async function createRealClient(
  userEmail: string,
  userPassword: string,
): Promise<SupabaseClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY required for integration tests",
    );
  }
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(url, anon);
  const { error } = await client.auth.signInWithPassword({
    email: userEmail,
    password: userPassword,
  });
  if (error) {
    throw new Error(`sign-in failed for ${userEmail}: ${error.message}`);
  }
  return client;
}
