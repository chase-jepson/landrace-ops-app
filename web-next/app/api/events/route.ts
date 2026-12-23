import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServerClient } from "@/lib/supabase-server";
import {
  EventSchema,
  PageViewSchema,
} from "@/lib/events.generated";
import { getEventHashSalt } from "@/lib/event-hash";

// NOTE on runtime:
//   Plan 33-07 originally specified `export const runtime = "edge"`. OpenNext
//   on Cloudflare Workers rejects edge-runtime route handlers in this codebase
//   (see web-next/app/api/cert/[id]/png/route.ts comment, Phase 30.1 SPEC OAR-09).
//   The default Node.js runtime on the Worker is what the rest of /api uses.
//   Web Crypto (crypto.subtle.digest) is available globally in both runtimes
//   on Node 22 and Cloudflare Workers, so the SHA-256 hashing path works either
//   way. Documented as a Rule 3 deviation in 33-07-SUMMARY.md.

// Discriminated union: body is either an event or a page_view.
// We use .extend() to graft the `kind` discriminator onto each generated schema.
const BodySchema = z.discriminatedUnion("kind", [
  EventSchema.extend({ kind: z.literal("event") }),
  PageViewSchema.extend({ kind: z.literal("page_view") }),
]);

// -----------------------------------------------------------------------------
// Per-isolate in-memory token bucket. 30 req / 5s per IP. Good enough for the
// MVP noise floor per the Phase 33 Architectural Responsibility Map. Cloudflare
// Workers run per-isolate, so this is NOT a global backstop.
//
// Eviction (review M-4 web-next / security M-3): a long-lived isolate that
// serves a steady stream of unique IPs would grow BUCKETS without bound.
// We cap the Map at MAX_BUCKETS entries; on overflow, drop full buckets
// (anything that hasn't been touched in REFILL_MS, which means it has
// already refilled to CAPACITY and is functionally a no-op). This keeps
// memory bounded without changing the rate-limit behavior — full buckets
// are indistinguishable from "never seen this IP".
// -----------------------------------------------------------------------------
type Bucket = { tokens: number; updatedAt: number };
const BUCKETS = new Map<string, Bucket>();
const CAPACITY = 30;
const REFILL_MS = 5_000;
const MAX_BUCKETS = 10_000;

function evictStaleBuckets(now: number): void {
  // Drop entries old enough to have refilled to CAPACITY. Their state is
  // identical to "no entry" so eviction is behavior-preserving.
  for (const [ip, b] of BUCKETS) {
    if (now - b.updatedAt >= REFILL_MS) BUCKETS.delete(ip);
  }
}

function takeToken(ip: string): boolean {
  const now = Date.now();
  // Cheap guard against unbounded growth — only walks the Map when we're
  // actually approaching the cap, so the steady-state hot path stays O(1).
  if (BUCKETS.size >= MAX_BUCKETS) evictStaleBuckets(now);
  const existing = BUCKETS.get(ip);
  const b: Bucket = existing ?? { tokens: CAPACITY, updatedAt: now };
  const elapsed = now - b.updatedAt;
  // Refill in fractional capacity-units, then clamp to CAPACITY.
  const refill = Math.floor((elapsed / REFILL_MS) * CAPACITY);
  if (refill > 0) {
    b.tokens = Math.min(CAPACITY, b.tokens + refill);
    b.updatedAt = now;
  }
  if (b.tokens <= 0) {
    BUCKETS.set(ip, b);
    return false;
  }
  b.tokens -= 1;
  BUCKETS.set(ip, b);
  return true;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function clientIp(req: NextRequest): string {
  // Cloudflare sets cf-connecting-ip, which is the trusted client IP behind
  // the CF edge. Fall back to x-forwarded-for first hop, then a sentinel.
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "0.0.0.0";
}


export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = clientIp(req);
  if (!takeToken(ip)) {
    return NextResponse.json(
      { ok: false, error: "rate_limited" },
      { status: 429 },
    );
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_json" },
      { status: 400 },
    );
  }

  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "invalid_body", details: parsed.error.issues },
      { status: 400 },
    );
  }
  const body = parsed.data;

  // session_id fallback to landraceops_sid cookie (D-14). The schema requires
  // a UUID, so a sentinel UUID from telemetry.ts will pass parse but the
  // cookie path is the real source for browser calls.
  const cookieSid = req.cookies.get("landraceops_sid")?.value;
  const sid = body.session_id || cookieSid;
  if (!sid) {
    return NextResponse.json(
      { ok: false, error: "session_id_required" },
      { status: 400 },
    );
  }

  const ua = req.headers.get("user-agent") ?? "";
  const salt = getEventHashSalt();
  const ip_hash = await sha256Hex(salt + ip);
  const ua_hash = await sha256Hex(salt + ua);

  // Anon Supabase client -- RLS policies events_anon_insert / page_views_anon_insert
  // gate the write. user_id is always null for anon emits per the policy.
  //
  // NOTE on .select() removal: an earlier version did
  // `.insert(...).select("id").single()` so it could return the row id
  // to the caller. Postgres translates that to `INSERT ... RETURNING id`,
  // which requires SELECT permission on the table — the anon role only
  // has INSERT (intentional: a SELECT grant would let the world read
  // every event ever emitted). The 500 manifested as
  // "permission denied for table events" for every unauthenticated POST.
  // Callers (telemetry.ts) discard the response anyway, so we just
  // confirm the write and return {ok: true}.
  const supabase = await createServerClient();

  // Discriminated-union switch with an exhaustive `never` check so
  // adding a third `kind` variant in BodySchema fails the typecheck here
  // instead of silently routing through the page_view branch (review
  // M-5 typescript).
  switch (body.kind) {
    case "event": {
      const { error } = await supabase
        .from("events")
        .insert({
          event_type: body.event_type,
          surface: body.surface,
          // Anon RLS requires user_id IS NULL; authenticated path can pass through.
          user_id: body.user_id ?? null,
          session_id: sid,
          properties: body.properties ?? {},
          ip_hash,
          ua_hash,
        });
      if (error) {
        return NextResponse.json(
          { ok: false, error: error.message },
          { status: 500 },
        );
      }
      return NextResponse.json({ ok: true });
    }
    case "page_view": {
      const { error } = await supabase
        .from("page_views")
        .insert({
          surface: body.surface,
          user_id: body.user_id ?? null,
          session_id: sid,
          route: body.route,
          referrer: body.referrer ?? null,
          utm_source: body.utm_source ?? null,
          utm_medium: body.utm_medium ?? null,
          utm_campaign: body.utm_campaign ?? null,
          utm_term: body.utm_term ?? null,
          utm_content: body.utm_content ?? null,
        });
      if (error) {
        return NextResponse.json(
          { ok: false, error: error.message },
          { status: 500 },
        );
      }
      return NextResponse.json({ ok: true });
    }
    default: {
      const exhaustive: never = body;
      void exhaustive;
      return NextResponse.json(
        { ok: false, error: "unhandled_kind" },
        { status: 400 },
      );
    }
  }
}

// Reject other methods explicitly so we don't advertise the surface.
export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ ok: false }, { status: 405 });
}
