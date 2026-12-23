// Phase 33-14 Task 1 — admin Realtime client helper.
//
// Two subscription helpers used by AlertsPill (33-14 Task 2) and any future
// admin client island that needs near-real-time updates from the admin DB.
//
// `subscribeAlertState` listens for postgres_changes on
// public.alert_conditions_state. RLS on that table requires is_admin(); the
// channel only fires for sessions whose JWT carries the admin role. If the
// websocket drops, the consumer falls back to the initial fetch result.
//
// `subscribeActivityFeed` listens for the broadcast topic emitted by the
// 33-05 trigger. Broadcast topics enforce admin-only RLS at subscribe time,
// so non-admins can't tap the firehose.
//
// IMPORTANT: this module is "use client" + lives under web-next/lib/admin/**.
// The CI guard `assert_admin_isolation.ts` treats lib/admin/* as admin-only;
// importing this from a public client component will fail the build.
"use client";

import type {
  RealtimeChannel,
  RealtimePostgresChangesPayload,
} from "@supabase/supabase-js";
import { REALTIME_LISTEN_TYPES } from "@supabase/supabase-js";
import { createBrowserClient } from "@/lib/supabase-browser";

type AlertStateRow = {
  condition_key: string;
  currently_firing: boolean;
};

/** Subscribe to alert_conditions_state row changes — used by AlertsPill. */
export function subscribeAlertState(
  onChange: (row: AlertStateRow) => void
): () => void {
  const supabase = createBrowserClient();
  const channel: RealtimeChannel = supabase
    .channel("public:alert_conditions_state")
    .on<AlertStateRow>(
      REALTIME_LISTEN_TYPES.POSTGRES_CHANGES,
      { event: "*", schema: "public", table: "alert_conditions_state" },
      (payload: RealtimePostgresChangesPayload<AlertStateRow>) => {
        // payload.new / .old are typed by RealtimePostgresChangesPayload but
        // the union of insert/update/delete shapes makes property access
        // narrowing a chore. We just need either side, so pick whichever
        // side carries data for this event.
        const row =
          ("new" in payload ? (payload.new as AlertStateRow | undefined) : undefined) ??
          ("old" in payload ? (payload.old as AlertStateRow | undefined) : undefined);
        if (row) onChange(row);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/** Subscribe to admin_activity_feed broadcast topic (from 33-05 trigger). */
export function subscribeActivityFeed(
  onActivity: (payload: Record<string, unknown>) => void
): () => void {
  const supabase = createBrowserClient();
  const channel = supabase
    .channel("admin_activity_feed")
    .on(
      "broadcast",
      { event: "new_activity" },
      (msg: { payload?: { record?: Record<string, unknown> } }) => {
        const record = msg.payload?.record;
        if (record) onActivity(record);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
