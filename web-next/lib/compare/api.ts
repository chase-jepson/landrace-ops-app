// Typed client wrappers for the Plan 32-07 /api/compare/* routes.
// Plan 32-12. Handoff: Plan 32-14 extends this file with processing-poll
// helpers; keep named exports so additions stay clean.

import { createBrowserClient } from "@/lib/supabase-browser";
import type {
  CreateRunResponse,
  HomeStore,
  RunStatus,
} from "./types";

import { getApiBaseUrl } from "@/lib/env";
const API_BASE = getApiBaseUrl();

// FastAPI current_user dependency reads Authorization: Bearer <jwt>. Cookies
// alone don't satisfy it (the Supabase session cookie is HttpOnly SSR-scoped).
// Client wrappers that hit auth-gated routes attach the Bearer header via
// supabase.auth.getSession(). Mirrors lib/admin/api.ts::bearerHeader.
async function bearerHeader(): Promise<Record<string, string>> {
  const supabase = createBrowserClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { authorization: `Bearer ${token}` } : {};
}

/** Error envelope envelope from Plan 32-11 (and Phase 28 D-26). */
export class ApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = "ApiError";
  }
}

/** FastAPI wraps error bodies in `{detail: {error: {code, message}}}` or
 *  sometimes flat `{error: {code, message}}`. The compare routes send
 *  `{detail: {error: "text", code, message?}}`; that text is not for
 *  visitors, so only the code and message are used. */
async function parseOrThrow<T>(response: Response): Promise<T> {
  if (response.ok) {
    return (await response.json()) as T;
  }
  let code = "unknown_error";
  let message = `HTTP ${response.status}`;
  try {
    const body = await response.json();
    const env = body?.detail?.error ?? body?.error ?? null;
    if (env && typeof env === "object") {
      code = env.code ?? code;
      message = env.message ?? message;
    } else if (typeof body?.detail?.code === "string") {
      code = body.detail.code;
      message = body.detail.message ?? message;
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

export async function searchHomeStores(
  q: string,
  signal?: AbortSignal,
): Promise<{ results: HomeStore[] }> {
  const r = await fetch(
    url(`/api/compare/home-search?q=${encodeURIComponent(q)}&limit=10`),
    { credentials: "include", signal },
  );
  return parseOrThrow<{ results: HomeStore[] }>(r);
}

/** Read the store's menu file. The server looks up the file name itself, so
 *  the client sends only the dispensary id. */
export async function ingestMenuByDispensary(
  dispensaryId: string,
): Promise<{ parse_id: string; product_count: number }> {
  const auth = await bearerHeader();
  const r = await fetch(url(`/api/compare/ingest/dispensary`), {
    method: "POST",
    headers: { "content-type": "application/json", ...auth },
    body: JSON.stringify({ dispensary_id: dispensaryId }),
    credentials: "include",
  });
  return parseOrThrow<{
    parse_id: string;
    product_count: number;
  }>(r);
}

export interface CreateRunBody {
  home_dispensary_id: string;
  parse_id: string;
  email: string;
}

export async function createRun(body: CreateRunBody): Promise<CreateRunResponse> {
  const auth = await bearerHeader();
  const r = await fetch(url(`/api/compare/runs`), {
    method: "POST",
    headers: { "content-type": "application/json", ...auth },
    body: JSON.stringify(body),
    credentials: "include",
  });
  return parseOrThrow<CreateRunResponse>(r);
}

export async function fetchRunStatus(runId: string): Promise<RunStatus> {
  const auth = await bearerHeader();
  const r = await fetch(url(`/api/compare/runs/${encodeURIComponent(runId)}`), {
    credentials: "include",
    headers: auth,
  });
  return parseOrThrow<RunStatus>(r);
}

/**
 * Plan 32-14 poll helper, returns the full Plan 32-07 RunStatusResponse
 * shape (vs the narrow 3-field `RunStatus` consumed by wizard step 5). Used
 * by ProcessingClient's @tanstack/react-query useQuery loop. Additive: does
 * not replace `fetchRunStatus` (Plan 32-12's review step consumes that one).
 */
export async function fetchRunSnapshot(
  runId: string,
  signal?: AbortSignal,
): Promise<import("./progress").RunSnapshot> {
  const auth = await bearerHeader();
  const r = await fetch(url(`/api/compare/runs/${encodeURIComponent(runId)}`), {
    credentials: "include",
    signal,
    headers: auth,
  });
  return parseOrThrow<import("./progress").RunSnapshot>(r);
}

export async function fetchReport(runId: string): Promise<unknown> {
  const auth = await bearerHeader();
  const r = await fetch(
    url(`/api/compare/runs/${encodeURIComponent(runId)}/report`),
    { credentials: "include", headers: auth },
  );
  return parseOrThrow(r);
}

export interface PdfGenerationResponse {
  download_url: string;
  filename: string;
  size_bytes: number;
}

/**
 * Trigger server-side PDF generation for a paid run (issue #131). The
 * API renders the print page via Playwright, uploads the PDF to R2, and
 * returns a signed download URL.
 */
export async function generateReportPdf(
  runId: string,
): Promise<PdfGenerationResponse> {
  const auth = await bearerHeader();
  const r = await fetch(
    url(`/api/compare/runs/${encodeURIComponent(runId)}/pdf`),
    { method: "POST", credentials: "include", headers: auth },
  );
  return parseOrThrow<PdfGenerationResponse>(r);
}

/** Maps an error code from the comparison API to operator-facing copy.
 *  Used by ReviewStep to render the banner after a failed Queue submission.
 *  Falls back to the server's own message (or a generic line) when the code
 *  is unrecognized so we never silently swallow a real reason. */
export function errorCopy(code: string, fallbackMessage?: string): string {
  switch (code) {
    case "email_invalid":
      return "That email domain doesn't accept mail. Use a different address so we can send your report.";
    case "free_tier_exhausted":
      return "You've already run a free comparison for this home store in the last 30 days.";
    case "free_tier_ip_cap":
      return "Too many free runs from this network today. Try again tomorrow.";
    case "ingest_missing":
    case "invalid_parse_id":
      return "We couldn't find the menu we just read. Go back to the Menu step and click Next again.";
    case "home_store_swap_blocked":
      return "You have another report still running for a different store. Wait for that one to finish before starting a new one.";
    case "feature_disabled":
      return "Comparison runs are temporarily disabled. Try again later.";
    default:
      return fallbackMessage && fallbackMessage.trim().length > 0
        ? fallbackMessage
        : "Something went wrong. Try again.";
  }
}
