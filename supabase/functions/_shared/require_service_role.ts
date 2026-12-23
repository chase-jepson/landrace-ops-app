// Shared role gate for cron-only Edge Functions. Only the service_role key
// may call them. pg_cron sends that key from the Supabase Vault.
//
// Use:
//   Deno.serve(async (req) => {
//     const denied = requireServiceRole(req);
//     if (denied) return denied;
//     // ... rest of handler ...
//   });

const SERVICE_ROLE_CLAIM = "service_role";

interface DecodedJwt {
  role?: string;
  [key: string]: unknown;
}

function decodeJwtPayload(token: string): DecodedJwt | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "===".slice((base64.length + 3) % 4);
    const json = atob(padded);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/**
 * Returns a 401/403 Response when the request is not service_role / admin.
 * Returns null when the request should proceed.
 */
export function requireServiceRole(req: Request): Response | null {
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) {
    return new Response(
      JSON.stringify({ error: "missing_bearer" }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }
  const token = auth.slice("Bearer ".length).trim();
  const claims = decodeJwtPayload(token);
  if (!claims) {
    return new Response(
      JSON.stringify({ error: "invalid_jwt" }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }
  // Supabase JWTs put the role at top-level `role`. Cron writes
  // service_role; nothing else should reach these functions.
  if (claims.role === SERVICE_ROLE_CLAIM) return null;
  return new Response(
    JSON.stringify({ error: "forbidden", code: "service_role_required" }),
    { status: 403, headers: { "Content-Type": "application/json" } },
  );
}
