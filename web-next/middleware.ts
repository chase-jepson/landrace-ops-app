import { NextResponse, type NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { v7 as uuidv7 } from "uuid";
import { createSupabaseMiddlewareClient } from "@/lib/supabase-middleware";

// Cloudflare Workers-safe middleware that:
// 1. Forwards the validated canna_theme cookie via x-canna-theme request header (Plan 29-01)
// 2. Refreshes the Supabase session on every request (Plan 29-07)
// 3. Mints first-party landraceops_sid cookie on first visit (Plan 33-06, D-14)
// 4. Gates /market-scan and /curated-catalog behind feature flags (Plan 30.1)
//
// Auth architecture (where each surface is protected):
//   - Operations Academy lessons (/operations-academy/[courseSlug]/[lessonSlug] and
//     /operations-academy/[courseSlug]/[lessonSlug]/section-quiz) are protected at
//     the RSC level via requireCourseAccess() + redirect("/signin"). NOT gated here.
//   - Operations Academy /manage/** uses requireUser() in the RSC layout.
//   - /admin/** is RSC-gated via requireAdmin().
//   - /market-scan, /curated-catalog and /trivia feature-flag gating happens in this
//     file AND in each page via requireFeature(), so a middleware bypass shows nothing.
// Do not add redundant middleware gates for RSC-protected routes — duplicate
// enforcement makes the auth model harder to audit (Phase 3.7 review H-2).
//
// Trust boundary: canna_theme cookie is browser-supplied (non-httpOnly per D-04);
// allowlist mitigates T-29-01-01. Session cookies are HTTP-only and refreshed via
// @supabase/ssr; cache-control: private, no-store written alongside any Set-Cookie
// (T-29-07-01 CDN cache mitigation). RLS (Plan 30-01) and requireUser() in RSCs
// (Plan 30-05/05a) remain the authoritative auth checks.
//
// landraceops_sid (Phase 33 D-14) is httpOnly + secure + SameSite=Lax — first-party
// functional identifier for pre-login telemetry stitching, NOT cross-site tracking.
// Time-ordered UUID v7 yields better B-tree locality on (session_id, occurred_at)
// composite indexes for events / page_views (RFC 9562).

const VALID_THEMES = new Set(["mint-dark", "orange-dark", "forest-light", "navy-light"]);
const DEFAULT_THEME = "mint-dark";

// Phase 33 D-14: anon session cookie name + 2-year retention.
const LANDRACEOPS_SID_COOKIE = "landraceops_sid";
const LANDRACEOPS_SID_MAX_AGE = 60 * 60 * 24 * 365 * 2;

// Security headers (review M-1 03-security). Applied to every middleware
// response so the browser enforces consistent guarantees across all surfaces.
//
// NOTES on each header:
//  - Strict-Transport-Security: 1y, no preload yet (we'd want 6mo of clean
//    runs before submitting to the HSTS preload list). includeSubDomains is
//    safe — every active subdomain is HTTPS.
//  - X-Frame-Options: DENY because we have no legitimate iframe embedders.
//    The certificate page renders standalone and the market-scan/operations-
//    academy products live under landraceops.com only. Tighter than CSP
//    frame-ancestors on browsers that still respect XFO over CSP.
//  - X-Content-Type-Options: nosniff prevents MIME-confusion uploads from
//    being executed; cheap, no callsite cost.
//  - Referrer-Policy: strict-origin-when-cross-origin matches Next's default
//    intent — we never want full URL with query string leaving our origin.
//  - Permissions-Policy: deny camera/mic/geolocation/USB/payment by default;
//    reopen if a future surface needs them.
//  - X-XSS-Protection: 0 explicitly disables the legacy XSS auditor; modern
//    browsers ignore it but the explicit 0 prevents heuristic bugs.
//
// DEFERRED: Content-Security-Policy. A correct CSP for this app needs to
// allow Supabase, Cloudflare R2, and Next.js's runtime style
// injection (Tailwind v4) — and the @opennextjs/cloudflare adapter has
// known CSP quirks around hydration scripts. Shipping a wrong CSP is
// worse than no CSP, so it's tracked as a separate item with a staging
// rollout via Report-Only first.
function applySecurityHeaders(res: NextResponse): void {
  const headers = res.headers;
  if (!headers.has("strict-transport-security")) {
    headers.set(
      "strict-transport-security",
      "max-age=31536000; includeSubDomains",
    );
  }
  if (!headers.has("x-frame-options")) {
    headers.set("x-frame-options", "DENY");
  }
  if (!headers.has("x-content-type-options")) {
    headers.set("x-content-type-options", "nosniff");
  }
  if (!headers.has("referrer-policy")) {
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
  }
  if (!headers.has("permissions-policy")) {
    headers.set(
      "permissions-policy",
      "camera=(), microphone=(), geolocation=(), usb=(), payment=()",
    );
  }
  if (!headers.has("x-xss-protection")) {
    headers.set("x-xss-protection", "0");
  }
}

// ---- Phase 30.1 flag-aware gate ----
// Module-level cache for feature flag values. Middleware runs on every request,
// so a per-request DB read is too expensive. Stale reads are bounded to FLAG_TTL_MS.
// Toggling at /admin/feature-flags also calls revalidatePath, which clears Next's
// page-level render cache; the 60s window only affects middleware-routed traffic.
type FlagCache = { value: boolean; expires: number };
const FLAG_TTL_MS = 60_000;
const flagCache = new Map<string, FlagCache>();

interface FlagReadClient {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        maybeSingle: () => Promise<{ data: { value: unknown } | null }>;
      };
    };
  };
}

async function readFlagCached(supabase: FlagReadClient, key: string): Promise<boolean> {
  const now = Date.now();
  const hit = flagCache.get(key);
  if (hit && hit.expires > now) return hit.value;
  const { data } = await supabase
    .from("feature_flags")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  const value = data?.value === true;
  flagCache.set(key, { value, expires: now + FLAG_TTL_MS });
  return value;
}

// Phase 33 D-14: stamps landraceops_sid on any response branch (next/redirect/rewrite)
// so a freshly-minted UUID v7 lands on the client regardless of which gate fires.
// httpOnly + secure + SameSite=Lax — first-party functional cookie, not cross-site
// tracking. Path "/" so every surface (curated-catalog / market-scan / academy /
// admin) sees the same session_id for telemetry stitching.
function stampSidCookie(res: NextResponse, sid: string): void {
  res.cookies.set(LANDRACEOPS_SID_COOKIE, sid, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: LANDRACEOPS_SID_MAX_AGE
  });
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  // ---- 1. Theme header forward (Plan 29-01 behavior preserved) ----
  const cookieTheme = request.cookies.get("canna_theme")?.value;
  const theme = cookieTheme && VALID_THEMES.has(cookieTheme) ? cookieTheme : DEFAULT_THEME;

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-canna-theme", theme);
  // Phase 33-14 fix: surface the pathname so server components can branch on
  // it without re-parsing referer / nextUrl. Used by AppShell to bypass the
  // global chrome on /admin routes (which have their own AdminShell).
  requestHeaders.set("x-pathname", request.nextUrl.pathname);

  const response = NextResponse.next({
    request: { headers: requestHeaders }
  });

  // ---- 1b. Phase 33 D-14: mint landraceops_sid on first visit. ----
  // We compute a fresh sid only when the cookie is absent. Branched returns
  // (redirect/rewrite below) re-stamp via stampSidCookie() so the new client
  // gets the cookie even when we don't fall through to the default response.
  const existingSid = request.cookies.get(LANDRACEOPS_SID_COOKIE)?.value;
  const newSid = existingSid ? null : uuidv7();
  if (newSid) {
    stampSidCookie(response, newSid);
  }

  // ---- 2. Supabase session refresh + capture user for the feature-flag gate ----
  // Exactly ONE auth lookup serves both purposes: it triggers the cookie
  // refresh side-effect AND returns the validated user the flag-gate uses to
  // bypass the 404 rewrite for admins.
  // `user = null` is the fail-closed default. If session refresh throws
  // (missing secrets in a preview env), non-admins still see the gated 404.
  let user: User | null = null;
  let supabaseClient: ReturnType<typeof createSupabaseMiddlewareClient> | null = null;
  try {
    supabaseClient = createSupabaseMiddlewareClient(request, response);
    ({ data: { user } } = await supabaseClient.auth.getUser());
  } catch (err) {
    // Supabase env vars missing in some deployments (preview without secrets) OR
    // Supabase outage in prod. Always surface to Worker logs (wrangler tail) — the
    // production gate previously here silently masked auth-provider failures.
    // user stays null → admin bypass below evaluates to false (defense-in-depth).
    console.error("[middleware] Supabase auth.getUser failed:", (err as Error).message);
  }

  // ---- 3. Phase 30.1 flag-aware gate: hide /market-scan and /curated-catalog ----
  //
  // When the matching feature flag is OFF, non-admin users get a 404 rewrite.
  // Admins always pass through (role read from user_profiles; defense-in-depth
  // is the requireUser + user_profiles.role check at the page level).
  // Default-deny: missing flag rows resolve to false.
  const path = request.nextUrl.pathname;
  const isMarketScan = path === "/market-scan" || path.startsWith("/market-scan/");
  const isCuratedCatalog = path === "/curated-catalog" || path.startsWith("/curated-catalog/");
  // Landrace Trivia (#349): gated for non-admins until launch. /trivia/play/
  // is carved out so invited players (anonymous, non-admin) can still join an
  // admin's test game - mirrors the isPrintRoute carve-out below.
  const isTrivia = path === "/trivia" || path.startsWith("/trivia/");
  const isTriviaPlay = path.startsWith("/trivia/play/");

  // The PDF render route (/market-scan/report/:id/print) is loaded by
  // headless Playwright with a signed HMAC token; it has no Supabase
  // session and is not user-facing. The page already self-gates on the
  // token (calls notFound() if missing/invalid) so the feature-flag gate
  // here would just block legitimate PDF generation when the flag is
  // off. Skip the gate for this exact path family.
  const isPrintRoute =
    path.startsWith("/market-scan/report/") && path.endsWith("/print");

  if (
    (isMarketScan ||
      isCuratedCatalog ||
      (isTrivia && !isTriviaPlay)) &&
    !isPrintRoute &&
    supabaseClient
  ) {
    const flagKey = isMarketScan
      ? "market_scan_enabled"
      : isCuratedCatalog
        ? "curated_catalog_enabled"
        : "trivia_enabled";
    // user_role is a top-level JWT claim from public.custom_access_token_hook
    // (Plan 33-02), NOT under app_metadata. The Supabase User object surfaces
    // app_metadata + user_metadata but drops top-level custom claims, so we
    // read user_profiles.role server-side. RLS allows the user to read their
    // own profile row.
    let isAdmin = false;
    if (user) {
      const { data: profile } = await supabaseClient
        .from("user_profiles")
        .select("role")
        .eq("user_id", user.id)
        .maybeSingle();
      isAdmin = profile?.role === "admin";
    }
    if (!isAdmin) {
      const enabled = await readFlagCached(supabaseClient as unknown as FlagReadClient, flagKey);
      if (!enabled) {
        const rewriteResponse = NextResponse.rewrite(new URL("/404", request.url));
        // D-14: still stamp landraceops_sid even when bouncing to /404 so the
        // visit shows up in admin telemetry under the same anon session.
        if (newSid) stampSidCookie(rewriteResponse, newSid);
        applySecurityHeaders(rewriteResponse);
        return rewriteResponse;
      }
    }
  }

  applySecurityHeaders(response);
  return response;
}

export const config = {
  matcher: [
    // Catch-all (excludes Next internals, static assets, favicons). Already covers
    // /market-scan and /curated-catalog; the explicit entries below are documentary
    // (Phase 30.1) and harmless duplicates.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
    "/market-scan/:path*",
    "/curated-catalog/:path*",
    "/pricing/:path*",
    "/trivia/:path*"
  ]
};
