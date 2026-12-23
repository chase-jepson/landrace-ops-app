"use client";

// Phase 33-10: client-side telemetry hooks. usePageView fires on every
// pathname change (and once on mount). emitAuthEvent is a thin wrapper for
// auth-page client islands; server actions emit through telemetry-server.ts
// instead so the cookie-bound session_id is read with first-class access.

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackPageView, trackEvent } from "./telemetry";
import type { EventType } from "./events.generated";

/**
 * Fires a page_view on mount and on every pathname change. Skips repeats
 * (so React strict-mode double-mount + back-button replays don't double-fire).
 *
 * Surface is hard-coded to "web-next". Multi-surface routing (e.g. /operations-academy
 * vs /market-scan) collapses into the same surface for now -- the route field on
 * page_views captures the page-level granularity admin needs.
 */
export function usePageView(): void {
  const pathname = usePathname();
  const lastRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastRef.current === pathname) return;
    lastRef.current = pathname;
    const referrer = typeof document !== "undefined" ? document.referrer : "";
    void trackPageView({
      surface: "web-next",
      route: pathname,
      referrer: referrer || undefined,
    });
  }, [pathname]);
}

/**
 * Thin wrapper over trackEvent for auth-related client emits. Auth events
 * happen mostly via server actions (which use telemetry-server.ts) but the
 * client wrapper exists for cases where an event is emitted from a
 * "use client" boundary (e.g. logout button, social sign-in callback).
 */
export async function emitAuthEvent(
  event_type: Extract<EventType, "signup" | "login" | "logout" | "password_reset" | "verify_email">,
  properties: Record<string, unknown> = {},
): Promise<void> {
  await trackEvent({
    event_type,
    surface: "web-next",
    properties,
  });
}
