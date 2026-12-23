import type { ReactElement } from "react";

import type { CalendarContext } from "@/lib/compare/report";

export interface CalendarContextCalloutProps {
  /** Calendar-context payload from the backend. May be null on legacy reports. */
  context: CalendarContext | null | undefined;
  /** Suppress the screen-only mint background when rendered for print. */
  forPrint?: boolean;
}

/**
 * CalendarContextCallout (PR 5.5, #254): one-line buying-calendar
 * context rendered above the Action Plan top-3. Anchors a report to
 * where the operator sits on the cannabis industry's 4/20 / 7/10 /
 * Croptober / Green Wednesday calendar so an "add 5 brands in 4-8
 * weeks" card landing inside a 7/10 commitment window reads as the
 * timing risk it is.
 *
 * The callout is non-prescriptive on purpose - it surfaces the
 * calendar window without re-ordering cards. Operators with their own
 * calendar discipline can ignore it.
 *
 * Returns null when:
 *  - the backend didn't emit a calendar_context dict (legacy reports), or
 *  - current_mode is missing (defensive against a malformed payload).
 */
export function CalendarContextCallout({
  context,
  forPrint = false,
}: CalendarContextCalloutProps): ReactElement | null {
  if (!context || !context.current_mode) {
    return null;
  }
  const className = forPrint
    ? "flex flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4"
    : "flex flex-col gap-2 rounded-[var(--radius-card)] border border-mint-soft bg-bg-elevated p-4";
  const { current_mode: currentMode, next_peak: nextPeak, caveat } = context;
  return (
    <section className={className} data-testid="calendar-context-callout">
      <span className="text-xs leading-5 uppercase tracking-wide text-text-secondary">
        Calendar context
      </span>
      <p className="text-sm leading-6 text-text-primary">
        Where you sit on the buying calendar: {currentMode}.
      </p>
      {nextPeak ? (
        <p className="text-xs leading-5 text-text-secondary">
          Next peak: <strong>{nextPeak.name}</strong> on {nextPeak.date} (
          {nextPeak.weeks_until} week
          {nextPeak.weeks_until === 1 ? "" : "s"} out).
        </p>
      ) : null}
      {caveat ? (
        <p className="text-xs leading-5 text-text-secondary">{caveat}</p>
      ) : null}
    </section>
  );
}
