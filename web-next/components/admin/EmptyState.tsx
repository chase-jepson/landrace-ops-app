// Phase 33-16 Task 1 — admin empty-state card.
//
// Used by AdminTable when rows.length === 0 and by every admin page that
// needs a "no data" placeholder. Matches the SP-4 surface (rounded-lg +
// neutral-900 bg + neutral-800 border) so empty states sit flush with the
// surrounding KPI cards.

import type { ReactElement } from "react";

export function EmptyState({
  title,
  hint
}: {
  title: string;
  hint?: string;
}): ReactElement {
  return (
    <div className="rounded-lg border border-border bg-bg-elevated p-12 text-center">
      <div className="text-sm font-semibold text-text-primary">{title}</div>
      {hint ? (
        <div className="mt-2 text-xs text-text-muted">{hint}</div>
      ) : null}
    </div>
  );
}
