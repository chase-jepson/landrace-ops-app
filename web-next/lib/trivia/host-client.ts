// Host-side authed fetch helper for Landrace Trivia. Players use
// X-Anon-Session-Token; hosts use the Supabase JWT in the
// Authorization header (FastAPI api/auth.py:current_user).

import { getApiBaseUrl } from "@/lib/env";

const API_BASE = getApiBaseUrl();

async function authHeaders(): Promise<Record<string, string>> {
  const { createBrowserClient } = await import("@/lib/supabase-browser");
  const supabase = createBrowserClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const h: Record<string, string> = { "content-type": "application/json" };
  if (token) h.authorization = `Bearer ${token}`;
  return h;
}

export async function postHost(
  path: string,
  body?: unknown,
): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: await authHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function getHost(path: string): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: "GET",
    headers: await authHeaders(),
  });
}
