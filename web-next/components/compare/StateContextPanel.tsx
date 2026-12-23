import type { ReactElement } from "react";

import type { StateContextBlock } from "@/lib/compare/report";

export interface StateContextPanelProps {
  /**
   * State-context payload from the backend. May be null on legacy
   * reports or when the home_state is missing/unseeded.
   */
  context: StateContextBlock | null | undefined;
  /** Suppress the screen-only mint background when rendered for print. */
  forPrint?: boolean;
}

/**
 * StateContextPanel (issue #306): 5-field state-resolved panel that
 * anchors the report in the home store's actual regulatory landscape
 * instead of the legacy "NJ Group B / NY OCM" placeholder. The block
 * names the primary regulator, the label pattern the operator is
 * filing against, the state's track-and-trace system, the tax stack,
 * and the most recent major rule change.
 *
 * Returns null when:
 *  - the backend didn't emit a state_context block (legacy reports),
 *  - the home_state is missing, or
 *  - the state is not yet seeded in STATE_CONTEXT.
 *
 * We render the whole panel or nothing - a half-filled state-context
 * block reads worse than no panel at all.
 */
export function StateContextPanel({
  context,
  forPrint = false,
}: StateContextPanelProps): ReactElement | null {
  if (!context || !context.regulator_name) {
    return null;
  }
  const className = forPrint
    ? "flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4"
    : "flex flex-col gap-3 rounded-[var(--radius-card)] border border-mint-soft bg-bg-elevated p-4";
  const rows: Array<{ label: string; value: string }> = [
    {
      label: "Regulator",
      value: `${context.regulator_name} (${context.regulator_rule_cite})`,
    },
    { label: "Label pattern", value: context.label_pattern },
    { label: "Track-and-trace", value: context.track_and_trace },
    { label: "Tax stack", value: context.tax_stack },
    { label: "Last major rule change", value: context.last_major_rule_change },
  ];
  return (
    <section className={className} data-testid="state-context-panel">
      <span className="text-xs leading-5 uppercase tracking-wide text-text-secondary">
        State context{context.state ? ` - ${context.state}` : ""}
      </span>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {rows.map((row) => (
          <div key={row.label} className="flex flex-col gap-0.5">
            <dt className="text-xs leading-5 text-text-secondary">
              {row.label}
            </dt>
            <dd className="text-sm leading-6 text-text-primary">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
