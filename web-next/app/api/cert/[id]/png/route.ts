import { redirect } from "next/navigation";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

/**
 * Public certificate PNG endpoint.
 *
 * Phase 30.1-06 originally rendered the PNG inline with `@vercel/og` on
 * Next.js's edge runtime. OpenNext on Cloudflare Workers rejects edge-runtime
 * route handlers, so the cf:build step failed (Phase 30.1 SPEC OAR-09). The
 * documented fallback is to render on Railway with Pillow and have this route
 * 302-redirect there. The public URL shape stays under landraceops.com so
 * Open Graph previews and existing share links keep working.
 */
export async function GET(_req: Request, ctx: RouteCtx): Promise<Response> {
  const { id } = await ctx.params;
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!apiBase) {
    return new Response("api base URL not configured", { status: 500 });
  }
  redirect(`${apiBase.replace(/\/+$/, "")}/api/cert/${encodeURIComponent(id)}/png`);
}
