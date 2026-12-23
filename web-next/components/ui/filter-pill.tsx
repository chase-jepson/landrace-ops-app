"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

export interface FilterPillProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  /** Counter badge shown when > 0 (e.g. "2" selections). */
  count?: number;
  /** Whether the pill popover/menu is open, used to rotate the chevron. */
  open?: boolean;
  /** Whether the pill has any selection (drives active border tint). */
  active?: boolean;
  trailing?: ReactNode;
}

// Plan 29-14 filter pill (image #27). Rounded, with dropdown chevron and
// optional count badge for multi-selects. Pairs with Popover/Combobox
// triggers via asChild.
export const FilterPill = forwardRef<HTMLButtonElement, FilterPillProps>(
  function FilterPill(
    { label, count, open, active, trailing, className, ...rest },
    ref
  ) {
    const hasCount = typeof count === "number" && count > 0;
    const isActive = active || hasCount;
    return (
      <button
        ref={ref}
        type="button"
        aria-expanded={open}
        data-state={open ? "open" : "closed"}
        data-active={isActive ? "true" : undefined}
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm transition-colors",
          "focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--mint-dim)]",
          // Phase 3.6 a11y C-5: filter pill border uses border-strong (3:1+
          // vs bg) so the inactive trigger is discoverable for sighted
          // keyboard users.
          isActive
            ? "border-mint-glow bg-mint-soft/40 text-text-primary"
            : "border-border-strong bg-bg-elevated text-text-secondary hover:border-mint-glow/60 hover:text-text-primary",
          className
        )}
        {...rest}
      >
        <span className="whitespace-nowrap">{label}</span>
        {hasCount ? (
          <span
            aria-hidden="true"
            className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-mint px-1.5 text-[10px] font-semibold text-bg-base"
          >
            {count}
          </span>
        ) : null}
        {trailing ?? (
          <ChevronDown
            className={cn(
              "h-4 w-4 opacity-60 transition-transform",
              open ? "rotate-180" : undefined
            )}
            aria-hidden="true"
          />
        )}
      </button>
    );
  }
);
