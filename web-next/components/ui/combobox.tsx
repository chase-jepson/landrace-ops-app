"use client";

import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "cmdk";
import { Check, ChevronsUpDown } from "lucide-react";
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
}

export interface ComboboxProps {
  options?: ComboboxOption[];
  queryFn?: (search: string) => Promise<ComboboxOption[]> | ComboboxOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  /** For async queryFn consumers: the currently-selected option's full
   *  record. Used so the trigger can display the saved label on first
   *  paint (before the user has typed anything / before any queryFn
   *  result arrives). */
  seedSelected?: ComboboxOption | null;
  placeholder?: string;
  searchPlaceholder?: string;
  /** Shown in the popover when the current result set is empty AND the
   *  user hasn't typed anything yet (async flow with no "start" prompt). */
  emptyMessage?: ReactNode;
  /** Shown in the popover when the user has typed a meaningful query
   *  and the backend returned 0 matches. Defaults to emptyMessage. */
  noResultsMessage?: ReactNode;
  disabled?: boolean;
  triggerClassName?: string;
  ariaLabel?: string;
  "data-testid"?: string;
}

export function Combobox({
  options,
  queryFn,
  value,
  onChange,
  seedSelected,
  placeholder = "Select…",
  searchPlaceholder = "Search…",
  emptyMessage = "No results",
  noResultsMessage,
  disabled,
  triggerClassName,
  ariaLabel,
  ...rest
}: ComboboxProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [async_options, setAsyncOptions] = useState<ComboboxOption[] | null>(null);

  useEffect(() => {
    if (!queryFn) return;
    let cancelled = false;
    Promise.resolve(queryFn(search)).then((result) => {
      if (!cancelled) setAsyncOptions(result);
    });
    return () => {
      cancelled = true;
    };
  }, [search, queryFn]);

  const effectiveOptions = queryFn ? (async_options ?? []) : (options ?? []);
  const selected =
    effectiveOptions.find((o) => o.value === value) ??
    (seedSelected && seedSelected.value === value ? seedSelected : undefined);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          // Phase 3.6 a11y H-12: cmdk renders role="combobox" on its own
          // <Command> root; doubling it on the trigger created nested
          // combobox roles that screen readers cannot parse. The trigger
          // is just a popover opener -> aria-haspopup="listbox" is correct.
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={ariaLabel ?? placeholder}
          disabled={disabled}
          className={cn("w-full justify-between", triggerClassName)}
          {...rest}
        >
          <span className={cn("truncate", !selected && "text-text-muted")}>
            {selected ? selected.label : placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 opacity-60" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0">
        <Command shouldFilter={!queryFn}>
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder={searchPlaceholder}
            className="h-10 w-full border-0 border-b border-border bg-transparent px-3 text-sm text-text-primary placeholder:text-text-muted outline-none"
          />
          <CommandList className="max-h-[240px] overflow-auto p-1">
            <CommandEmpty className="px-3 py-6 text-center text-sm text-text-muted">
              {search.trim().length >= 2 && noResultsMessage
                ? noResultsMessage
                : emptyMessage}
            </CommandEmpty>
            {effectiveOptions.map((option) => (
              <CommandItem
                key={option.value}
                // cmdk uses `value` as a stable identity for highlight /
                // active state. If two items have the same label, shared
                // `value` makes cmdk treat them as one row, which was
                // causing every duplicate-named row to render as active.
                // Prefix with the real id so every row is unique.
                value={`${option.value}__${option.label}`}
                onSelect={() => {
                  onChange(option.value === value ? null : option.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex cursor-pointer items-center justify-between rounded-[var(--radius-input)] px-2.5 py-2 text-sm text-text-primary",
                  "aria-selected:bg-surface-1",
                  value === option.value && "bg-mint-soft text-mint",
                  "hover:bg-surface-1"
                )}
              >
                <span className="flex flex-col">
                  <span>{option.label}</span>
                  {option.description ? (
                    <span className="text-xs text-text-muted">{option.description}</span>
                  ) : null}
                </span>
                {value === option.value ? (
                  <Check className="h-4 w-4 text-mint" aria-hidden="true" />
                ) : null}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
