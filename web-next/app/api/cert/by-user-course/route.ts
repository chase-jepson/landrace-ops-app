/**
 * Authenticated cert PDF download route.
 *
 * Resolves a (user_id, course_id) pair to the matching certificate id
 * from public.user_path_completion (1:1 unique constraint), enforces
 * access (viewer is the target user, OR viewer is an admin of an org
 * the target belongs to), then proxies the PDF bytes from the FastAPI
 * cert renderer at NEXT_PUBLIC_API_BASE_URL/api/cert/{id}/pdf.
 *
 * The FastAPI endpoint itself is unauthenticated by cert id (the id is
 * an unguessable UUID) — gating happens here, not at Railway.
 */

import { createServerClient } from "@/lib/supabase-server";
import { createServiceRoleClient } from "@/lib/supabase-service-role";

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const userId = url.searchParams.get("user_id");
  const courseId = url.searchParams.get("course_id");
  if (!userId || !courseId) {
    return new Response("user_id and course_id required", { status: 400 });
  }

  const userClient = await createServerClient();
  const {
    data: { user: viewer }
  } = await userClient.auth.getUser();
  if (!viewer) {
    return new Response("Sign in required", { status: 401 });
  }

  const supabase = createServiceRoleClient();

  // 1. Find the cert id for this (user, course). If no row, the user
  //    hasn't completed the course — there is no cert.
  // Pass shape via Supabase's select<Row> generic so callers don't need
  // to `as { id: string }` cast the result (review M-4 typescript).
  const { data: completion } = await supabase
    .from("user_path_completion")
    .select("id")
    .eq("user_id", userId)
    .eq("course_id", courseId)
    .maybeSingle<{ id: string }>();
  if (!completion) {
    return new Response("Certificate not found", { status: 404 });
  }
  const certId = completion.id;

  // 2. Authorize: viewer is the target, or viewer admins an org the
  //    target is a member of.
  if (viewer.id !== userId) {
    const [{ data: viewerAdminRow }, { data: targetMemberRows }] = await Promise.all([
      supabase
        .from("organization_admins")
        .select("org_id")
        .eq("user_id", viewer.id)
        .maybeSingle<{ org_id: string }>(),
      supabase
        .from("organization_members")
        .select<"org_id", { org_id: string }>("org_id")
        .eq("user_id", userId)
    ]);

    const viewerOrgId = viewerAdminRow?.org_id;
    const targetOrgIds = new Set(
      (targetMemberRows ?? []).map((r) => r.org_id)
    );
    if (!viewerOrgId || !targetOrgIds.has(viewerOrgId)) {
      return new Response("Forbidden", { status: 403 });
    }
  }

  // 3. Proxy PDF bytes from the renderer.
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBase) {
    return new Response("api base URL not configured", { status: 500 });
  }
  const upstream = await fetch(
    `${apiBase.replace(/\/+$/, "")}/api/cert/${encodeURIComponent(certId)}/pdf`
  );
  if (!upstream.ok) {
    return new Response("Cert renderer failed", { status: 502 });
  }

  // Forward the body and the Content-Disposition (so the browser
  // downloads with a sensible filename) but force private caching.
  const headers = new Headers();
  headers.set("Content-Type", "application/pdf");
  headers.set("Cache-Control", "private, max-age=0, no-store");
  const disposition = upstream.headers.get("content-disposition");
  if (disposition) headers.set("Content-Disposition", disposition);

  return new Response(upstream.body, { status: 200, headers });
}
