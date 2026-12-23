import type { ReactElement } from "react";

import type {
  FederalTriggerContext,
  FederalTriggerEvent,
} from "@/lib/compare/report";

export interface FederalTriggerPanelProps {
  /**
   * Federal-trigger payload from the backend. May be null on legacy
   * reports or when the editorial calendar is exhausted.
   */
  context: FederalTriggerContext | null | undefined;
  /** Suppress the screen-only mint background when rendered for print. */
  forPrint?: boolean;
}

interface ImpactBadgeProps {
  impact: NonNullable<FederalTriggerEvent["impact"]>;
}

/**
 * Issue #332: per-state impact badge. Visual weight scales with
 * impact level so the GM's eye lands on the high-impact rows first.
 * Tones map to existing severity tokens to avoid expanding the
 * palette for one panel.
 */
function ImpactBadge({ impact }: ImpactBadgeProps): ReactElement {
  const toneClass =
    impact === "high"
      ? "border-mint/40 bg-mint-dim text-mint"
      : impact === "medium"
        ? "border-border bg-bg-base text-text-secondary"
        : "border-border bg-bg-base text-text-muted";
  const label = impact.toUpperCase();
  return (
    <span
      className={`inline-flex items-center rounded-[var(--radius-pill)] border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${toneClass}`}
      data-testid={`federal-trigger-impact-${impact}`}
    >
      {label} impact
    </span>
  );
}

/**
 * FederalTriggerPanel (issue #307): editorial federal-trigger calendar
 * block surfaced on the Summary tab. Anchors the report against the
 * next 2-3 DOJ / DEA / Farm Bill / SAFER events so Ops Leaders plan
 * against trigger events, not the calendar date.
 *
 * Returns null when:
 *  - the backend didn't emit a federal_trigger_context block
 *    (legacy reports), or
 *  - the editorial list is exhausted (no upcoming events).
 *
 * The list itself is editorial - someone updates
 * api/services/scoring/federal_calendar.py when events shift. The FE
 * only renders the block; it doesn't compute weeks-until or dates.
 *
 * Issue #332: when the backend supplies per-event ``impact`` (low /
 * medium / high), render a badge next to each row so the operator
 * sees the per-state weight on every event. Plus an optional local
 * rule-context line so the block carries a regional layer rather
 * than reading as purely federal.
 */
export function FederalTriggerPanel({
  context,
  forPrint = false,
}: FederalTriggerPanelProps): ReactElement | null {
  if (!context || context.events.length === 0) {
    return null;
  }
  const className = forPrint
    ? "flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4"
    : "flex flex-col gap-3 rounded-[var(--radius-card)] border border-mint-soft bg-bg-elevated p-4";
  return (
    <section className={className} data-testid="federal-trigger-panel">
      <span className="text-xs leading-5 uppercase tracking-wide text-text-secondary">
        Federal triggers ahead{context.state ? ` for ${context.state}` : ""}
      </span>
      <ul className="flex flex-col gap-2">
        {context.events.map((event) => (
          <li key={event.date} className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-sm leading-6 text-text-primary">
                {event.label}
              </span>
              <span className="flex items-center gap-2 text-xs leading-5 tabular-nums text-text-secondary">
                {event.impact ? <ImpactBadge impact={event.impact} /> : null}
                <span>
                  {event.date} ({event.weeks_until} week
                  {event.weeks_until === 1 ? "" : "s"} out)
                </span>
              </span>
            </div>
            <p className="text-xs leading-5 text-text-secondary">{event.why}</p>
          </li>
        ))}
      </ul>
      {context.local ? (
        <div
          className="flex flex-col gap-0.5 rounded-[var(--radius-input)] border border-border bg-bg-base px-3 py-2"
          data-testid="federal-trigger-local"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="text-sm leading-6 text-text-primary">
              {context.local.label}
            </span>
            <span className="text-xs leading-5 tabular-nums text-text-secondary">
              {context.local.date} ({context.local.weeks_until} week
              {context.local.weeks_until === 1 ? "" : "s"} out)
            </span>
          </div>
          <p className="text-xs leading-5 text-text-secondary">
            {context.local.why}
          </p>
        </div>
      ) : null}
      <p className="text-xs leading-5 italic text-text-secondary">
        {context.synthesis}
      </p>
    </section>
  );
}
