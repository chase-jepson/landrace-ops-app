"use client";

import type { ReactElement, ReactNode } from "react";
import { usePageView } from "@/lib/telemetry-hooks";

/**
 * Phase 33-10 Task 1: client-side page_view emitter mounted at the root of
 * the App Router tree. Re-fires on every pathname change.
 *
 * Provider pattern (vs an effect at the layout level) keeps the hook isolated
 * to a single client island, so the rest of layout.tsx remains a server
 * component and admin-isolation guards still pass.
 */
export function TelemetryProvider({ children }: { children: ReactNode }): ReactElement {
  usePageView();
  return <>{children}</>;
}
