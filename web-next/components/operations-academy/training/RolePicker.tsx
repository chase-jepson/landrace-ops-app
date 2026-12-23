"use client";

import type { ReactElement } from "react";
import { cn } from "@/lib/cn";

/**
 * Launch role slugs + labels (Phase 30 D-22).
 * These are the ONLY valid role values stored in user_profiles.role_slug.
 * Keep labels in sync with the onboarding copy contract in 30-UI-SPEC.md.
 */
export const LAUNCH_ROLES = [
  { slug: "budtender", label: "Budtender" },
  { slug: "compliance-manager", label: "Compliance Manager" },
  { slug: "store-manager-gm", label: "Store Manager / GM" }
] as const;

export const NOT_IN_INDUSTRY_SLUG = "not-in-industry";
export const NOT_IN_INDUSTRY_LABEL = "Not in the industry, just learning";

interface RolePickerProps {
  selected: string | null;
  onSelect: (slug: string) => void;
}

/**
 * Controlled 4-option role picker used inside the onboarding flow.
 * - Parent owns `selected`; the component never manages its own selection state.
 * - Each button is `type="button"` so it cannot submit its enclosing form by accident.
 * - `aria-pressed` gives assistive tech the same selection signal as the visual ring.
 * - All colour tokens come from the Phase 29 design system (no emerald/red/neutral).
 */
export function RolePicker({ selected, onSelect }: RolePickerProps): ReactElement {
  const options = [
    ...LAUNCH_ROLES,
    { slug: NOT_IN_INDUSTRY_SLUG, label: NOT_IN_INDUSTRY_LABEL }
  ];

  return (
    <div className="flex flex-col gap-2" role="group" aria-label="Select your role">
      {options.map((option) => {
        const isSelected = selected === option.slug;
        return (
          <button
            key={option.slug}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(option.slug)}
            className={cn(
              "w-full rounded-[var(--radius-input)] border px-4 py-3 text-left text-sm font-medium text-text-primary transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow",
              isSelected
                ? "border-mint bg-bg-elevated"
                : "border-border bg-bg-base hover:border-mint/50"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
