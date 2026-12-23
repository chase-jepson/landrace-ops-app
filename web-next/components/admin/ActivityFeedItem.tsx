// Phase 33-15 Task 2 — single row in the live activity feed.
//
// Two row shapes share one component:
//   kind=event  : surface tint + event_type + optional user prefix
//   kind=error  : surface tint + StatusDot + message
//
// Surface colors come from --color-surface-* tokens defined in globals.css.
// Unknown surfaces fall back to a neutral grey dot.
//
// Time is rendered in UTC (HH:MM:SSZ) so admins reading the feed across
// timezones see a stable string. The ISO timestamp is preserved on the
// occurred_at attribute for tooling / E2E selectors.

import type { ReactElement } from "react";
import { StatusDot } from "./StatusDot";

export interface ActivityItem {
  kind: "event" | "error";
  id: string;
  occurred_at: string;
  surface: string;
  event_type?: string | null;
  level?: string | null;
  message?: string | null;
  user_id?: string | null;
}

const SURFACE_COLORS: Record<string, string> = {
  "web-next": "var(--color-surface-website)",
  "comparison-tool": "var(--color-surface-compare)",
  training: "var(--color-surface-training)",
  fastapi: "var(--color-surface-website)"
};

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--:--";
  return d.toISOString().slice(11, 19) + "Z";
}

function statusFor(level: string | null | undefined): "ok" | "warn" | "error" {
  if (level === "fatal" || level === "error") return "error";
  if (level === "warn") return "warn";
  return "ok";
}

export function ActivityFeedItem({ item }: { item: ActivityItem }): ReactElement {
  const tint = SURFACE_COLORS[item.surface] ?? "#737373";

  return (
    <div
      className="flex h-12 items-center gap-3 border-b border-border px-3 py-2 transition-colors last:border-b-0 hover:bg-surface-1/50"
      data-occurred-at={item.occurred_at}
    >
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: tint }}
        aria-label={item.surface}
      />
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {item.kind === "error" ? (
          <>
            <StatusDot status={statusFor(item.level)} />
            <span className="truncate text-sm text-text-primary">
              {item.message ?? "(no message)"}
            </span>
          </>
        ) : (
          <span className="truncate text-sm text-text-primary">
            <span className="font-mono text-xs text-text-secondary">{item.surface}</span>
            {" · "}
            <span className="font-semibold text-text-primary">{item.event_type}</span>
            {item.user_id ? (
              <span className="text-xs text-text-muted">
                {" · user "}
                {item.user_id.slice(0, 8)}
              </span>
            ) : null}
          </span>
        )}
      </div>
      <span className="shrink-0 font-mono text-[10px] text-text-muted">
        {fmtTime(item.occurred_at)}
      </span>
    </div>
  );
}
