"use client";

import { useMemo, useState, type ReactElement } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FilterPill } from "@/components/ui/filter-pill";

export interface MultiSelectOption {
  value: string;
  label: string;
}

export interface MultiSelectPillProps {
  label: string;
  options: MultiSelectOption[];
  value: string[];
  onChange: (next: string[]) => void;
  /** Optional live-search over the option list (client-side filter). */
  searchable?: boolean;
  emptyMessage?: string;
  className?: string;
  /** Plan 29.1-08 (Gate 1 re-walk issue 2): when true, the Popover.Content
   *  is bumped to `--z-dropdown-in-modal` (750) so it stacks above the
   *  bottom-sheet Drawer (`--z-modal`, 700) when rendered inside it.
   *  FilterPillsResponsive passes this on the mobile branch only. */
  insideModal?: boolean;
}

// Plan 29-14: rounded pill trigger + popover with checkbox list. Count
// badge in trigger reflects `value.length`. Used for Type / License /
// Category / Subcategory / Classification filters where multi-select
// matches the site language (image #29).
export function MultiSelectPill({
  label,
  options,
  value,
  onChange,
  searchable,
  emptyMessage = "No options",
  className,
  insideModal
}: MultiSelectPillProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    if (!searchable || !query.trim()) return options;
    const q = query.trim().toLowerCase();
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, searchable, query]);

  function toggle(v: string): void {
    if (value.includes(v)) onChange(value.filter((x) => x !== v));
    else onChange([...value, v]);
  }

  function clear(): void {
    onChange([]);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterPill
          label={label}
          count={value.length}
          open={open}
          className={className}
        />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn(
          "w-64 p-0",
          // Plan 29.1-08 (Gate 1 re-walk issue 2): raise above the
          // bottom-sheet Drawer when rendered inside it.
          insideModal && "z-[var(--z-dropdown-in-modal)]"
        )}
      >
        {searchable ? (
          // Plan 29.1-07 (Gate 1 issue 2): below md the typeahead is hidden
          // entirely. Inside the mobile bottom-sheet Drawer (Radix Dialog),
          // iOS Safari/Chrome focus-follows-mount would pop the keyboard the
          // moment the popover opened, hiding the option list. D-09 says
          // filters apply live, users tap options directly; typeahead
          // stays desktop-only where the physical keyboard makes it valuable.
          <div className="hidden md:block border-b border-border p-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search…"
              className="h-9 w-full rounded-[var(--radius-input)] border border-border bg-bg-base px-3 text-sm text-text-primary placeholder:text-text-muted focus:border-mint-glow focus:outline-none"
            />
          </div>
        ) : null}
        {/* Phase 3.6 a11y H-6 (P3.2): the listbox role demands the full
            WAI-ARIA listbox keyboard contract (aria-activedescendant +
            arrow-key navigation among options). We chose the
            less-surprising path: this is functionally a checkbox list inside
            a popover. Each row is a real <button role="checkbox"> with
            aria-checked, which screen readers announce as "Indica, checkbox,
            checked, button" - matches what the user sees and supports Tab
            navigation natively. */}
        <ul
          className="max-h-[260px] overflow-y-auto overscroll-contain touch-pan-y p-1"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm text-text-muted">{emptyMessage}</li>
          ) : (
            filtered.map((o) => {
              const selected = value.includes(o.value);
              return (
                <li key={o.value}>
                  <button
                    type="button"
                    onClick={() => toggle(o.value)}
                    role="checkbox"
                    aria-checked={selected}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-[var(--radius-input)] px-2.5 py-2 text-sm text-text-primary",
                      "hover:bg-surface-1",
                      selected ? "bg-mint-soft/60 text-mint" : undefined
                    )}
                  >
                    <span>{o.label}</span>
                    {selected ? (
                      <Check className="h-4 w-4 text-mint" aria-hidden="true" />
                    ) : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
        {value.length > 0 ? (
          <div className="border-t border-border px-2 py-1.5 text-right">
            <button
              type="button"
              onClick={clear}
              className="text-xs text-text-secondary hover:text-text-primary"
            >
              Clear
            </button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
