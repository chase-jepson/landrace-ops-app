"use client";

import type { ReactElement } from "react";

interface ProgressPanelProps {
  stepText: string;
  completed: number;
  total: number;
  etaText: string;
}

/**
 * Pure visual: accepts computed strings + numbers and renders the card.
 * Token-aware (mint-dark default, plus orange-dark / forest-light / navy-light).
 *
 * UI-SPEC Surface 2 (Plan 32-14):
 * - Secondary surface (bg-bg-elevated + border-border)
 * - Current step text (body 14px)
 * - Linear progress bar (h-2 track + mint fill)
 * - ETA line (meta 12px muted)
 * - aria-live="polite" so screen readers announce step changes
 * - role="progressbar" with aria-valuenow|min|max for the bar
 */
export function ProgressPanel({
  stepText,
  completed,
  total,
  etaText,
}: ProgressPanelProps): ReactElement {
  const indeterminate = total <= 0;
  const pct = indeterminate
    ? 0
    : Math.min(100, Math.max(0, Math.round((completed / total) * 100)));
  return (
    <section
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
    >
      {/*
        Single status region so SR users get one announcement per state
        change. Previously the section had aria-live="polite" AND the
        nested <p> had role="status" — same text twice (review M-5 a11y).
      */}
      <p className="text-sm leading-6 text-text-primary" role="status">
        {stepText}
      </p>
      <div
        className="relative h-2 w-full overflow-hidden rounded bg-surface-1"
        // When indeterminate (total = 0, pre-cohort-pick), drop the
        // numeric aria attrs so screen readers announce "indeterminate"
        // instead of "0% complete".
        role="progressbar"
        aria-valuenow={indeterminate ? undefined : pct}
        aria-valuemin={indeterminate ? undefined : 0}
        aria-valuemax={indeterminate ? undefined : 100}
        aria-label="Run progress"
      >
        {indeterminate ? (
          // Animated stripe + sliding highlight communicates "working,
          // we just don't know how far along yet" without lying about
          // percent. The slide animation lives in globals.css.
          <div className="absolute inset-0 overflow-hidden rounded">
            <div className="absolute inset-y-0 -left-1/3 w-1/3 animate-[progress-indeterminate_1.6s_ease-in-out_infinite] rounded bg-mint/70" />
          </div>
        ) : (
          <div
            className="h-full rounded bg-mint transition-[width] duration-300"
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
      <p className="text-xs leading-5 text-text-muted">{etaText}</p>
    </section>
  );
}
