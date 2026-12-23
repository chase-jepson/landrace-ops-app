"use client";

import { Check } from "lucide-react";
import type { ReactElement } from "react";
import { cn } from "@/lib/cn";
import type { WizardStep } from "@/lib/compare/types";

interface StepIndicatorProps {
  currentStep: WizardStep;
}

export const STEPS = ["Menu", "Review", "Queue"] as const;

export function StepIndicator({
  currentStep,
}: StepIndicatorProps): ReactElement {
  return (
    <ol
      aria-label="Wizard progress"
      className="flex flex-wrap items-center gap-2 text-xs leading-5"
    >
      {STEPS.map((label, idx) => {
        const stepNum = idx + 1;
        const isCurrent = stepNum === currentStep;
        const isPast = stepNum < currentStep;
        const dotClass = isCurrent
          ? "bg-mint"
          : isPast
            ? "bg-text-secondary"
            : "bg-surface-2";
        const labelClass = isCurrent
          ? "text-mint"
          : isPast
            ? "text-text-secondary"
            : "text-text-muted";
        return (
          // Phase 3.6 a11y H-7: aria-current="step" on the active <li>
          // and a visually-hidden " (completed)" suffix on past steps so
          // screen-reader users get programmatic step state instead of a
          // flat list.
          <li
            key={label}
            aria-current={isCurrent ? "step" : undefined}
            className="flex items-center gap-2"
          >
            <span
              aria-hidden="true"
              className={cn(
                "flex h-3 w-3 items-center justify-center rounded-full",
                dotClass,
              )}
              data-testid={`step-dot-${stepNum}`}
              data-state={isCurrent ? "current" : isPast ? "past" : "future"}
            >
              {isPast ? (
                <Check className="h-2 w-2 text-bg-base" aria-hidden="true" />
              ) : null}
            </span>
            <span className={labelClass}>
              {label}
              {isPast ? <span className="sr-only"> (completed)</span> : null}
            </span>
            {stepNum < STEPS.length ? (
              <span className="text-text-muted" aria-hidden="true">
                →
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
