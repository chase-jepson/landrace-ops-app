"use client";

import { useCallback, useMemo, type ReactElement } from "react";
import { X } from "lucide-react";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";
import { listDispensaries } from "@/lib/api";

export interface Dispensary {
  id: string;
  name: string;
  city?: string | null;
  state?: string | null;
  address?: string | null;
}

export interface DispensaryComboboxProps {
  value: string | null;
  onValueChange: (next: string | null) => void;
  /** Pre-populated label for the currently selected dispensary so the
   *  trigger can display it before the user runs any search. Pass the
   *  row from the DB when hydrating a saved profile. */
  selectedDispensary?: Dispensary | null;
  placeholder?: string;
}

function dispensaryToOption(d: Dispensary): ComboboxOption {
  const locationParts = [d.city, d.state].filter(Boolean).join(", ");
  const description = [d.address, locationParts].filter(Boolean).join(" · ");
  return {
    value: d.id,
    label: d.name,
    description: description || undefined
  };
}

export function DispensaryCombobox({
  value,
  onValueChange,
  selectedDispensary,
  placeholder = "Select your home dispensary…",
}: DispensaryComboboxProps): ReactElement {
  // Typeahead query, server-side search against /api/dispensaries.
  const queryFn = useCallback(async (search: string): Promise<ComboboxOption[]> => {
    const trimmed = search.trim();
    const params: Parameters<typeof listDispensaries>[0] = {
      limit: 25,
      ...(trimmed.length >= 2 ? { search: trimmed } : {})
    };
    const r = await listDispensaries(params);
    return r.data.map((d) =>
      dispensaryToOption({
        id: d.id,
        name: d.name,
        city: d.city ?? null,
        state: d.state ?? null,
        address: d.address ?? null
      })
    );
  }, []);

  // When a dispensary is already saved on the profile, seed its label so
  // the trigger renders the right name on initial paint.
  const seedOption = useMemo<ComboboxOption | null>(() => {
    if (!selectedDispensary || selectedDispensary.id !== value) return null;
    return dispensaryToOption(selectedDispensary);
  }, [selectedDispensary, value]);

  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">
        <Combobox
          queryFn={queryFn}
          seedSelected={seedOption}
          value={value}
          onChange={onValueChange}
          placeholder={placeholder}
          searchPlaceholder="Search dispensaries…"
          emptyMessage="Type 2+ characters to search"
          noResultsMessage="No dispensaries match your search"
        />
      </div>
      {value ? (
        <button
          type="button"
          onClick={() => onValueChange(null)}
          aria-label="Clear home dispensary"
          className="inline-flex h-11 w-11 md:h-9 md:w-9 shrink-0 items-center justify-center rounded-[var(--radius-input)] border border-border bg-bg-elevated text-text-secondary transition hover:border-border-active hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
