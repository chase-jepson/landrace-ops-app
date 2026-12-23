import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@/lib/supabase-server";
import type { EventType, Surface } from "@/lib/events.generated";

// errors.surface allows the wider set per migration 20260424001000_admin_telemetry.sql.
type ErrorSurface =
  | "web-next"
  | "training"
  | "compare"
  | "api"
  | "edge"
  | "worker";

type ErrorInput = {
  level: "debug" | "info" | "warn" | "error" | "fatal";
  surface: ErrorSurface;
  message: string;
  route?: string;
  user_id?: string | null;
  session_id?: string | null;
  stack?: string;
  component_stack?: string;
  request_id?: string;
  build_sha?: string;
  properties?: Record<string, unknown>;
};

/**
 * Server-only error emit helper. Writes a row to public.errors via the
 * anon-Supabase client (RLS gates the insert). Never cascades into the
 * caller — but per silent-failure M-1, surface PostgREST errors via
 * console.warn so a chronically-broken telemetry path shows up in logs
 * instead of disappearing into a silent no-op.
 */
export async function trackErrorServer(e: ErrorInput): Promise<void> {
  try {
    const supabase = await createServerClient();
    const { error } = await supabase.from("errors").insert({
      level: e.level,
      surface: e.surface,
      message: e.message,
      route: e.route ?? null,
      user_id: e.user_id ?? null,
      session_id: e.session_id ?? null,
      stack: e.stack ?? null,
      component_stack: e.component_stack ?? null,
      request_id: e.request_id ?? null,
      build_sha: e.build_sha ?? process.env.BUILD_SHA ?? null,
      properties: e.properties ?? {},
    });
    if (error) {
      console.warn(
        "[telemetry] trackErrorServer: errors insert failed:",
        error.message,
      );
    }
  } catch (cause) {
    // Defensive: createServerClient/auth could throw before insert. Don't
    // cascade, but make the failure visible.
    console.warn("[telemetry] trackErrorServer threw:", cause);
  }
}

type EmitEventInput = {
  event_type: EventType;
  surface?: Surface;
  user_id?: string | null;
  properties?: Record<string, unknown>;
};

/**
 * Server-only event emit helper for use inside server actions, route
 * handlers, and RSC. Writes directly to public.events via the anon Supabase
 * client (the events_anon_insert RLS policy gates on session_id presence and
 * user_id IS NULL; the events_admin_all policy covers authenticated writes).
 *
 * session_id is read from the landraceops_sid cookie set by middleware
 * (Plan 33-06, D-14). If the cookie is absent we no-op rather than emit
 * with a synthetic id -- middleware should have stamped it.
 *
 * Per D-01: web-next server actions emit through this helper (which still
 * goes through Supabase + RLS), NOT via HTTP self-call to /api/events. The
 * HTTP route exists for the browser surfaces; server actions can
 * insert directly without paying the round-trip cost or fighting Cloudflare
 * Worker egress quirks.
 */
export async function emitEventServer(input: EmitEventInput): Promise<void> {
  try {
    const cookieStore = await cookies();
    const session_id = cookieStore.get("landraceops_sid")?.value;
    if (!session_id) return; // middleware should have stamped it

    const supabase = await createServerClient();
    const { error } = await supabase.from("events").insert({
      event_type: input.event_type,
      surface: input.surface ?? "web-next",
      user_id: input.user_id ?? null,
      session_id,
      properties: input.properties ?? {},
    });
    if (error) {
      // Don't cascade, but surface so RLS / schema drift doesn't disappear
      // into a silent no-op (silent-failure M-1).
      console.warn(
        "[telemetry] emitEventServer: events insert failed:",
        error.message,
      );
    }
  } catch (cause) {
    console.warn("[telemetry] emitEventServer threw:", cause);
  }
}
