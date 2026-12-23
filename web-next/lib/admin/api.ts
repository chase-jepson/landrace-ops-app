// Typed client wrappers for the Plan 32-15 /api/admin/runs/* endpoints.
// Each wrapper auto-attaches a Supabase Bearer token from the browser session
// so the FastAPI current_user dependency (which requires Authorization:
// Bearer) can authenticate. The server-side page handles the admin-role
// gate via Supabase SSR before we ever get here.

import { createBrowserClient } from "@/lib/supabase-browser";
import { ApiError } from "@/lib/compare/api";

import { getApiBaseUrl } from "@/lib/env";
const API_BASE = getApiBaseUrl();

export type AdminRunStatus =
  | "pending"
  | "paid"
  | "reading"
  | "scoring"
  | "completed"
  | "failed"
  | "refunded";

export interface AdminRun {
  run_id: string;
  status: AdminRunStatus;
  tier: "free" | "paid";
  created_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  competitors_read: number;
  competitors_total: number;
  owner_email: string | null;
  home_store_name: string | null;
  home_store_city: string | null;
  cost_cents: number;
}

export interface ListAdminRunsResponse {
  runs: AdminRun[];
  total: number;
  page: number;
  page_size: number;
}

async function bearerHeader(): Promise<Record<string, string>> {
  const supabase = createBrowserClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { authorization: `Bearer ${token}` } : {};
}

async function parseOrThrow<T>(response: Response): Promise<T> {
  if (response.ok) {
    return (await response.json()) as T;
  }
  let code = "unknown_error";
  let message = `HTTP ${response.status}`;
  try {
    const body = await response.json();
    const env = body?.detail?.error ?? body?.detail ?? body?.error ?? null;
    if (env && typeof env === "object") {
      code = env.code ?? code;
      message = env.message ?? message;
    } else if (typeof body?.detail === "string") {
      message = body.detail;
    }
  } catch {
    // non-JSON body; keep defaults
  }
  throw new ApiError(response.status, code, message);
}

function url(path: string): string {
  return `${API_BASE}${path}`;
}

export async function listAdminRuns(
  page: number = 1,
  pageSize: number = 25,
): Promise<ListAdminRunsResponse> {
  const auth = await bearerHeader();
  const r = await fetch(
    url(`/api/admin/runs?page=${page}&page_size=${pageSize}`),
    { credentials: "include", cache: "no-store", headers: auth },
  );
  return parseOrThrow<ListAdminRunsResponse>(r);
}

export async function requeueRun(
  runId: string,
): Promise<{ requeued: true; run_id: string }> {
  const auth = await bearerHeader();
  const r = await fetch(
    url(`/api/admin/runs/${encodeURIComponent(runId)}/requeue`),
    { method: "POST", credentials: "include", headers: auth },
  );
  return parseOrThrow(r);
}

export async function refundRun(
  runId: string,
): Promise<{ refund_triggered: true; run_id: string }> {
  const auth = await bearerHeader();
  const r = await fetch(
    url(`/api/admin/runs/${encodeURIComponent(runId)}/refund`),
    { method: "POST", credentials: "include", headers: auth },
  );
  return parseOrThrow(r);
}
