// Phase 33-17 Task 3a — /api/admin/revenue Next.js proxy.
//
// Forwards GET to the FastAPI handler so the /admin/revenue client page can
// call /api/admin/revenue (same-origin) without doing its own bearer dance.
// FastAPI's require_admin gate is the upstream auth boundary; this route
// adds a defense-in-depth `requireAdmin()` so a misconfigured upstream OR a
// stolen anon session can't hit FastAPI in the first place (review M-7
// web-next / typescript M-3).
import "server-only";

import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  // requireAdmin() throws notFound() (404) for non-admins. We catch outside
  // the try/catch below so a non-admin sees 404, not 500.
  await requireAdmin();
  const { getRevenue } = await import("@/lib/admin/client");
  try {
    const data = await getRevenue();
    return NextResponse.json(data);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
