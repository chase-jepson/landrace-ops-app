import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { requireCourseAccess } from "@/lib/training/access";
import { signTrainingMedia } from "@/lib/training/signed-media";

// Not an edge route: OpenNext on Cloudflare Workers rejects those.
export const dynamic = "force-dynamic";

// <course>/<lesson>/<file>, with plain names only.
const MEDIA_KEY = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(mp4|webp|png|jpg|vtt)$/;
const NO_STORE = { "cache-control": "private, no-store" };

const notFound = (): NextResponse =>
  new NextResponse("not found", { status: 404, headers: NO_STORE });

/**
 * Lesson videos, posters, and captions. The bucket is private.
 *
 * After the access check, a video or poster request is redirected to a signed
 * link that expires. Captions pass through this route, because browsers load a
 * <track> file from the same origin only. A refused request gets a 404.
 */
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const { path } = await ctx.params;
  const key = path.join("/");
  if (path.length !== 3 || !MEDIA_KEY.test(key)) return notFound();

  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if ((await requireCourseAccess(user?.id ?? null, path[0])) !== "granted") return notFound();

  const link = signTrainingMedia(key);
  if (!link) return new NextResponse("training media is not set up", { status: 500 });
  if (!key.endsWith(".vtt")) return NextResponse.redirect(link, { status: 302, headers: NO_STORE });

  const captions = await fetch(link);
  if (!captions.ok) return notFound();
  return new NextResponse(await captions.arrayBuffer(), {
    headers: {
      "content-type": "text/vtt; charset=utf-8",
      "cache-control": "private, max-age=300, must-revalidate"
    }
  });
}
