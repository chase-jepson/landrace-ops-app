"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FilterPill } from "@/components/ui/filter-pill";
import type { MultiSelectOption } from "@/components/ui/multi-select-pill";

export interface AsyncMultiSelectPillProps {
  label: string;
  value: string[];
  onChange: (next: string[]) => void;
  /** Loads the default list (e.g. top-100 by attachment count). */
  loadDefault: () => Promise<MultiSelectOption[]>;
  /** Optional live-search against a larger set. Called on input changes
   *  after a debounce. If omitted, searching filters the default list. */
  queryFn?: (q: string) => Promise<MultiSelectOption[]>;
  searchPlaceholder?: string;
  emptyMessage?: string;
  /** Plan 29.1-08 (Gate 1 re-walk issue 2): when true, the Popover.Content
   *  is bumped to `--z-dropdown-in-modal` (750) so it stacks above the
   *  bottom-sheet Drawer (`--z-modal`, 700) when rendered inside it. */
  insideModal?: boolean;
}

// Plan 29-14: combo of MultiSelectPill + async typeahead. Used by Brand
// and Strain filters, top-N defaults fetched on open, debounced search
// against /api/brands?search= or /api/strains?search= as user types.
export function AsyncMultiSelectPill({
  label,
  value,
  onChange,
  loadDefault,
  queryFn,
  searchPlaceholder = "Search…",
  emptyMessage = "No options",
  insideModal
}: AsyncMultiSelectPillProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<MultiSelectOption[]>([]);
  const [defaultList, setDefaultList] = useState<MultiSelectOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Plan 29-14 v4: prefetch on mount so the list is already there
  // when the user opens the pill. Was on-open before, felt empty.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadDefault()
      .then((r) => {
        if (cancelled) return;
        const sorted = [...r].sort((a, b) =>
          a.label.localeCompare(b.label, undefined, { sensitivity: "base" })
        );
        setDefaultList(sorted);
        setOptions(sorted);
      })
      .catch(() => {
        if (!cancelled) setDefaultList([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced search.
  const onQueryChange = useCallback(
    (q: string) => {
      setQuery(q);
      if (debounceRef.current) clearTimeout(debounceRef.current);

      if (!q.trim()) {
        setOptions(defaultList ?? []);
        return;
      }

      if (!queryFn) {
        // Local filter only.
        const needle = q.trim().toLowerCase();
        setOptions((defaultList ?? []).filter((o) => o.label.toLowerCase().includes(needle)));
        return;
      }

      setLoading(true);
      debounceRef.current = setTimeout(async () => {
        try {
          const res = await queryFn(q.trim());
          const sorted = [...res].sort((a, b) =>
            a.label.localeCompare(b.label, undefined, { sensitivity: "base" })
          );
          setOptions(sorted);
        } catch {
          setOptions([]);
        } finally {
          setLoading(false);
        }
      }, 200);
    },
    [defaultList, queryFn]
  );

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
        <FilterPill label={label} count={value.length} open={open} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn(
          "w-72 p-0",
          // Plan 29.1-08 (Gate 1 re-walk issue 2): raise above the
          // bottom-sheet Drawer when rendered inside it.
          insideModal && "z-[var(--z-dropdown-in-modal)]"
        )}
      >
        {/* Plan 29.1-07 (Gate 1 issue 2): below md the typeahead is hidden
            entirely. Inside the mobile bottom-sheet Drawer (Radix Dialog),
            iOS Safari/Chrome focus-follows-mount would pop the keyboard the
            moment the popover opened, hiding the option list. D-09 says
            filters apply live, users tap options directly; typeahead
            stays desktop-only where the physical keyboard makes it valuable.
            The default list is prefetched on mount so the option list is
            already populated when the popover opens on mobile. */}
        <div className="hidden md:block border-b border-border p-2">
          <input
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 w-full rounded-[var(--radius-input)] border border-border bg-bg-base px-3 text-sm text-text-primary placeholder:text-text-muted focus:border-mint-glow focus:outline-none"
          />
        </div>
        {/* Plan 33-A11y H-6: same pattern as MultiSelectPill. role="checkbox"
            on each <button> matches the visual checkmark UX better than a
            listbox/option pattern (which would imply single-select and
            arrow-key roving focus). */}
        <ul
          className="max-h-[280px] overflow-y-auto overscroll-contain touch-pan-y p-1"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          {loading && options.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm text-text-muted">Loading…</li>
          ) : options.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm text-text-muted">{emptyMessage}</li>
          ) : (
            options.map((o) => {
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
                    <span className="truncate">{o.label}</span>
                    {selected ? (
                      <Check className="h-4 w-4 shrink-0 text-mint" aria-hidden="true" />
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
