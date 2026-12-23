// Browser-safe telemetry helper.
//
// Posts to /api/events. The route validates against the generated zod
// schemas (web-next/lib/events.generated.ts) and inserts via the anon
// Supabase client so RLS catches privilege escalation. See plan 33-07.

import {
  EventSchema,
  PageViewSchema,
  type EventInput,
  type PageViewInput,
} from "@/lib/events.generated";

const ENDPOINT = "/api/events";

async function post(body: unknown): Promise<void> {
  try {
    await fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      // Survive page unload so logout / page-leave events still ship.
      keepalive: true,
    });
  } catch {
    // Telemetry must never throw into user code paths.
  }
}

// session_id is server-derived from the landraceops_sid cookie when absent --
// /api/events handles the fallback. We pass a sentinel UUID through the
// generated schema's safeParse so the type still has session_id present.
const SENTINEL_SESSION_ID = "00000000-0000-0000-0000-000000000000";

export async function trackEvent(
  ev: Omit<EventInput, "session_id"> & { session_id?: string },
): Promise<void> {
  const parsed = EventSchema.safeParse({
    session_id: ev.session_id ?? SENTINEL_SESSION_ID,
    ...ev,
  });
  if (!parsed.success) {
    // Silently drop -- never crash the caller. Server-side validation is the
    // authoritative gate; client-side parse is best-effort early reject.
    return;
  }
  await post({ kind: "event", ...ev });
}

export async function trackPageView(
  pv: Omit<PageViewInput, "session_id"> & { session_id?: string },
): Promise<void> {
  const parsed = PageViewSchema.safeParse({
    session_id: pv.session_id ?? SENTINEL_SESSION_ID,
    ...pv,
  });
  if (!parsed.success) return;
  await post({ kind: "page_view", ...pv });
}
