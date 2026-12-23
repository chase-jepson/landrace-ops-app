// Phase 33-14 Task 3 — StatusDot.
//
// 8px colored circle with optional inline label. Used wherever the admin UI
// needs a low-chrome at-a-glance health indicator (sidebar System badge,
// Realtime connection state). Four discrete states:
//   ok    — emerald-500
//   warn  — amber-500
//   error — red-500
//   idle  — neutral-600
//
// title attribute carries the accessible description for sighted users on
// hover; aria-label on the dot itself ensures screen readers receive the
// status string when no inline label is rendered.

type Status = "ok" | "warn" | "error" | "idle";

const COLORS: Record<Status, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  error: "bg-red-500",
  idle: "bg-neutral-600"
};

export function StatusDot({ status, label }: { status: Status; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2" title={label ?? status}>
      <span
        className={`h-2 w-2 rounded-full ${COLORS[status]}`}
        aria-label={status}
        role="img"
      />
      {label && <span className="text-xs text-text-secondary">{label}</span>}
    </span>
  );
}
