// Server-only report fetch wrapper. Kept server-only (imports
// @/lib/supabase-server -> next/headers, which is client-bundle-incompatible).

import { createServerClient } from "@/lib/supabase-server";
import type { ReportPayload } from "./report";

import { getApiBaseUrl } from "@/lib/env";
const API_BASE = getApiBaseUrl();

export interface ReportFetchError {
  code: string;
  message: string;
  status: number;
}

export type ReportFetchResult =
  | { ok: true; payload: ReportPayload }
  | { ok: false; error: ReportFetchError };

/** Server-side report fetch. Pulls the Supabase session access_token and
 *  forwards it as a Bearer header, FastAPI current_user reads Authorization,
 *  not the cookie. Returns a discriminated union so route code can branch on
 *  status without throwing. */
export async function fetchReportServer(
  runId: string,
  // `cookieHeader` is retained as a legacy-compat argument, ignored. The
  // report page passes headers().get('cookie') already, but we derive the
  // Bearer token from the Supabase session instead (32-uat fix).
  _cookieHeader?: string,
): Promise<ReportFetchResult> {
  const supabase = await createServerClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const headers: Record<string, string> = {};
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  const r = await fetch(
    `${API_BASE}/api/compare/runs/${encodeURIComponent(runId)}/report`,
    {
      headers,
      cache: "no-store",
    },
  );
  if (r.ok) {
    const payload = (await r.json()) as ReportPayload;
    return { ok: true, payload };
  }
  let code = "unknown_error";
  let message = `HTTP ${r.status}`;
  try {
    const body = await r.json();
    const env = body?.detail?.error ?? body?.error ?? null;
    if (env && typeof env === "object") {
      code = env.code ?? code;
      message = env.message ?? message;
    } else if (typeof body?.detail === "string") {
      message = body.detail;
    }
  } catch {
    // non-JSON error body; keep defaults
  }
  return { ok: false, error: { code, message, status: r.status } };
}

/**
 * Server-side report fetch by signed render token (issue #131).
 * Used by the print-only page that the Playwright PDF renderer loads —
 * no Supabase session required, since the token itself proves
 * authorization.
 */
export async function fetchReportByTokenServer(
  runId: string,
  token: string,
): Promise<ReportFetchResult> {
  const r = await fetch(
    `${API_BASE}/api/compare/runs/${encodeURIComponent(runId)}/report-by-token?token=${encodeURIComponent(token)}`,
    { cache: "no-store" },
  );
  if (r.ok) {
    const payload = (await r.json()) as ReportPayload;
    return { ok: true, payload };
  }
  let code = "unknown_error";
  let message = `HTTP ${r.status}`;
  try {
    const body = await r.json();
    const env = body?.detail?.error ?? body?.error ?? null;
    if (env && typeof env === "object") {
      code = env.code ?? code;
      message = env.message ?? message;
    } else if (typeof body?.detail === "string") {
      message = body.detail;
    }
  } catch {
    // non-JSON error body; keep defaults
  }
  return { ok: false, error: { code, message, status: r.status } };
}
