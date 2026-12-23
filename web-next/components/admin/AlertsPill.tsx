// Phase 33-14 Task 2 — Alerts pill (header status indicator).
//
// Shows a compact pill in the admin top bar that turns red when at least one
// row in public.alert_conditions_state has currently_firing=true. Renders the
// firing count when > 0, "All clear" otherwise. Click navigates to
// /admin/alerts.
//
// Update path:
//   1. Initial fetch on mount — gives correct state on hard navigation and
//      survives a websocket failure (T-32-14-05 mitigation).
//   2. Realtime subscription on public:alert_conditions_state — every row
//      change re-counts. RLS gates the channel to admins; non-admins (which
//      shouldn't even reach this component) cannot subscribe.
//
// The component lives inside the (admin) shell that already passed
// requireAdmin(), so by the time it mounts, we know the viewer is an admin
// (T-32-14-02 mitigation).
"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createBrowserClient } from "@/lib/supabase-browser";
import { subscribeAlertState } from "@/lib/admin/realtime";

export function AlertsPill() {
  const [firingCount, setFiringCount] = useState(0);

  useEffect(() => {
    let disposed = false;
    const supabase = createBrowserClient();

    async function recount() {
      const { count, error } = await supabase
        .from("alert_conditions_state")
        .select("condition_key", { count: "exact", head: true })
        .eq("currently_firing", true);
      if (disposed) return;
      if (error) {
        // RLS denial or transport failure — treat as zero rather than render
        // a misleading "firing" state with no data behind it.
        setFiringCount(0);
        return;
      }
      setFiringCount(count ?? 0);
    }

    void recount();
    const unsub = subscribeAlertState(() => {
      void recount();
    });

    return () => {
      disposed = true;
      unsub();
    };
  }, []);

  const firing = firingCount > 0;
  const label = firing ? `${firingCount} firing` : "All clear";
  const ariaLabel = firing ? `${firingCount} alert(s) firing` : "No alerts firing";

  return (
    <Link
      href="/admin/alerts"
      aria-label={ariaLabel}
      className={
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors " +
        (firing
          ? "border-[var(--color-alerts-firing)] bg-[var(--color-alerts-firing)]/10 text-[var(--color-alerts-firing)] hover:bg-[var(--color-alerts-firing)]/20"
          : "border-[var(--color-alerts-ok)] bg-[var(--color-alerts-ok)]/10 text-[var(--color-alerts-ok)] hover:bg-[var(--color-alerts-ok)]/20")
      }
    >
      <Bell size={12} />
      <span>{label}</span>
    </Link>
  );
}
