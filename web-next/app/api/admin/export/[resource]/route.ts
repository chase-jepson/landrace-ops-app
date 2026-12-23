// Phase 33-18 Task 1 — /api/admin/export/[resource] Next.js streaming proxy.
//
// Forwards GET to FastAPI's /api/admin/export/{resource} with the user's
// Supabase access token as a Bearer header. The FastAPI handler streams
// text/csv via asyncpg COPY TO STDOUT; this route pipes the upstream body
// through unmodified so the full result set never lives in JS memory.
//
// runtime = "nodejs" (NOT edge): we need fetch streaming + Node's stream
// semantics. The OpenNext-on-Workers build still respects this for app
// router handlers — they run in the Worker's nodejs-compat shell.
import "server-only";

import type { NextRequest } from "next/server";

import { createServerClient } from "@/lib/supabase-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { getApiBaseUrl } from "@/lib/env";
const API_BASE = getApiBaseUrl();

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ resource: string }> },
): Promise<Response> {
  const { resource } = await ctx.params;

  // First-line auth gate: no session → 401 before we ever touch FastAPI.
  // FastAPI re-verifies via require_admin on its end (defense in depth).
  const supabase = await createServerClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    return new Response("unauthorized", { status: 401 });
  }

  const upstream = new URL(
    `/api/admin/export/${encodeURIComponent(resource)}${req.nextUrl.search}`,
    API_BASE,
  );

  const res = await fetch(upstream.toString(), {
    method: "GET",
    headers: { authorization: `Bearer ${token}` },
    // Disable response caching at the fetch layer — exports must always
    // hit the upstream so audit log rows fire correctly.
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text();
    return new Response(body, { status: res.status });
  }

  // Forward the streaming body, the upstream Content-Disposition (filename
  // includes from/to dates), and the upstream content type. If upstream
  // omits the disposition, fall back to a sane default per resource.
  const disposition =
    res.headers.get("content-disposition") ??
    `attachment; filename="${resource}.csv"`;

  return new Response(res.body, {
    status: 200,
    headers: {
      "Content-Type": res.headers.get("content-type") ?? "text/csv",
      "Content-Disposition": disposition,
      "Cache-Control": "no-store",
    },
  });
}
