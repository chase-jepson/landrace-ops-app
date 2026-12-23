// Phase 33-17 Task 1 — right-side JSON before/after drawer (UI-SPEC §12).
//
// Opens 600px wide on the right of the viewport with two stacked <pre>
// blocks: red-tinted "before" + emerald-tinted "after". No syntax-aware diff
// — the audit log already records both snapshots verbatim, and side-by-side
// JSON is enough for the audit-log inspector use case (D-06).
//
// Closes on Escape OR backdrop click; the inner aside stops propagation so
// clicking inside doesn't dismiss.
"use client";

import { useEffect } from "react";

function pretty(v: unknown): string {
  if (v === null) return "null";
  if (v === undefined) return "undefined";
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

export function JsonDiffDrawer({
  open,
  onClose,
  title,
  before,
  after
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  before: unknown;
  after: unknown;
}) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/60"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="h-full overflow-y-auto border-l border-border bg-bg-elevated"
        style={{ width: 600 }}
      >
        <div className="sticky top-0 flex items-center justify-between border-b border-border bg-bg-elevated px-6 py-4">
          <h3 className="text-base font-semibold text-text-primary">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="text-text-secondary hover:text-text-primary"
          >
            ×
          </button>
        </div>
        <div className="flex flex-col gap-4 p-6">
          <div>
            <div className="mb-2 font-mono text-[10px] uppercase text-text-muted">
              Before
            </div>
            <pre className="overflow-x-auto rounded border border-border bg-bg-base p-3 font-mono text-xs text-red-300">
              {pretty(before)}
            </pre>
          </div>
          <div>
            <div className="mb-2 font-mono text-[10px] uppercase text-text-muted">
              After
            </div>
            <pre className="overflow-x-auto rounded border border-border bg-bg-base p-3 font-mono text-xs text-emerald-300">
              {pretty(after)}
            </pre>
          </div>
        </div>
      </aside>
    </div>
  );
}
