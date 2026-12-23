// Phase 33-15 Task 2 — Realtime-subscribed activity feed.
//
// Subscribes to the broadcast topic `admin_activity_feed` (33-05 trigger
// payload, surfaced by 33-14's subscribeActivityFeed helper). Every payload
// is treated as an ActivityItem and prepended to the in-memory buffer.
//
// MAX_ITEMS = 100 caps the buffer (T-32-15-03 — prevents unbounded memory
// growth on long-lived admin sessions). Newer items push older ones off the
// tail.
//
// Dedupe: a Set tracks ids we've already shown. The trigger should never
// re-emit but we guard anyway because Realtime can deliver duplicate payloads
// after a websocket reconnect.

"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import { ActivityFeedItem, type ActivityItem } from "./ActivityFeedItem";
import { subscribeActivityFeed } from "@/lib/admin/realtime";

const MAX_ITEMS = 100;

export function ActivityFeed({ initial }: { initial: ActivityItem[] }): ReactElement {
  const [items, setItems] = useState<ActivityItem[]>(initial);
  const seenRef = useRef<Set<string>>(new Set(initial.map((i) => i.id)));

  useEffect(() => {
    const unsub = subscribeActivityFeed((payload) => {
      const item = payload as unknown as ActivityItem;
      if (!item || typeof item.id !== "string") return;
      if (seenRef.current.has(item.id)) return;
      seenRef.current.add(item.id);
      setItems((prev) => [item, ...prev].slice(0, MAX_ITEMS));
    });
    return unsub;
  }, []);

  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-bg-elevated py-8 text-center text-sm text-text-muted">
        No activity yet
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-bg-elevated">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2 className="text-base font-semibold text-text-primary">Live Activity</h2>
        <span className="font-mono text-[10px] text-text-muted">
          {items.length} recent
        </span>
      </div>
      <div className="max-h-[480px] divide-y divide-border overflow-y-auto">
        {items.map((item) => (
          <ActivityFeedItem key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}
