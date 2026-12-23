"use client";

import { useActionState, useState, useEffect, useRef, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DispensaryCombobox, type Dispensary } from "@/components/dispensary-combobox";
import { THEMES, THEME_SWATCHES, type Theme } from "@/lib/tokens";
import { cn } from "@/lib/cn";
import { toast } from "sonner";
import { updateProfileAction, type ProfileActionState } from "./actions";

type CatalogView = "table" | "card";
type MarketScanView = "table" | "map";

export interface ProfileFormInitial {
  display_name: string;
  theme: Theme;
  home_dispensary_id: string | null;
  catalog_default_view: CatalogView;
  market_scan_default_view: MarketScanView;
}

export interface ProfileFormProps {
  initialProfile: ProfileFormInitial;
  selectedDispensary?: Dispensary | null;
}

const initialState: ProfileActionState = { ok: false };

export function ProfileForm({ initialProfile, selectedDispensary }: ProfileFormProps): ReactElement {
  const [displayName, setDisplayName] = useState(initialProfile.display_name ?? "");
  const [theme, setTheme] = useState<Theme>(initialProfile.theme ?? "mint-dark");
  const [homeDispensaryId, setHomeDispensaryId] = useState<string | null>(initialProfile.home_dispensary_id);
  const [catalogView, setCatalogView] = useState<CatalogView>(
    initialProfile.catalog_default_view ?? "table"
  );
  const [marketScanView, setMarketScanView] = useState<MarketScanView>(
    initialProfile.market_scan_default_view ?? "table"
  );
  const [state, formAction, pending] = useActionState(updateProfileAction, initialState);
  const router = useRouter();
  const prevOk = useRef(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    if (state.ok && !prevOk.current) {
      prevOk.current = true;
      toast.success("Profile saved");
      setJustSaved(true);
      const timer = setTimeout(() => setJustSaved(false), 2500);
      router.refresh();
      return () => clearTimeout(timer);
    } else if (!state.ok) {
      prevOk.current = false;
    }
  }, [state.ok, router]);

  return (
    <form action={formAction} className="space-y-6" noValidate>
      <Field label="Display name" htmlFor="display_name" error={state.fieldErrors?.display_name}>
        <Input
          id="display_name"
          name="display_name"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          autoComplete="nickname"
          required
          maxLength={80}
        />
      </Field>

      <fieldset className="space-y-2">
        {/* Phase 3.6 a11y C-3 + C-4: native <input type="radio"> inside a
            fieldset/legend gives correct keyboard semantics for free
            (Tab onto group, Arrow keys move within, Tab off) and announces
            "radio button, Mint dark, 1 of 4" instead of "button, pressed".
            The leading Check icon (selected only) plus a 2px border on
            selected is the non-color selection cue (C-3). */}
        <legend className="text-sm font-medium text-text-secondary">Theme</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {THEMES.map((t) => {
            const swatch = THEME_SWATCHES[t];
            const selected = t === theme;
            return (
              <label
                key={t}
                className={cn(
                  "relative flex cursor-pointer items-center gap-2 rounded-[var(--radius-input)] px-3 py-2 text-left text-sm transition",
                  "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-mint-glow",
                  selected
                    ? "border-2 border-mint bg-mint-soft text-mint"
                    : "border-2 border-border-strong bg-bg-elevated text-text-secondary hover:border-border-active hover:text-text-primary"
                )}
              >
                <input
                  type="radio"
                  name="theme"
                  value={t}
                  checked={selected}
                  onChange={() => setTheme(t)}
                  className="sr-only"
                />
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border-strong"
                  style={{ background: swatch.bg }}
                  aria-hidden="true"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: swatch.accent }}
                  />
                </span>
                <span className="truncate">{swatch.label}</span>
                {selected ? (
                  <Check
                    className="ml-auto h-4 w-4 shrink-0 text-mint"
                    aria-hidden="true"
                  />
                ) : null}
              </label>
            );
          })}
        </div>
        {state.fieldErrors?.theme ? (
          <p role="alert" className="text-xs text-destructive">{state.fieldErrors.theme}</p>
        ) : null}
      </fieldset>

      <div className="space-y-1.5">
        <span className="text-xs font-medium text-text-secondary">Home dispensary</span>
        <input type="hidden" name="home_dispensary_id" value={homeDispensaryId ?? ""} />
        <DispensaryCombobox
          value={homeDispensaryId}
          onValueChange={setHomeDispensaryId}
          selectedDispensary={selectedDispensary}
        />
        {state.fieldErrors?.home_dispensary_id ? (
          <p role="alert" className="text-xs text-destructive">
            {state.fieldErrors.home_dispensary_id}
          </p>
        ) : null}
      </div>

      <ViewPreference
        legend="Curated Catalog default view"
        name="catalog_default_view"
        value={catalogView}
        onChange={setCatalogView}
        options={[
          { value: "table", label: "Table" },
          { value: "card", label: "Card grid" }
        ]}
      />

      <ViewPreference
        legend="Market Scan default view"
        name="market_scan_default_view"
        value={marketScanView}
        onChange={setMarketScanView}
        options={[
          { value: "table", label: "Table" },
          { value: "map", label: "Map" }
        ]}
      />

      {state.error ? (
        <p role="alert" className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" size="md" disabled={pending}>
          {pending ? "Saving…" : justSaved ? "Saved ✓" : "Save profile"}
        </Button>
        {justSaved ? (
          <span className="text-xs text-mint" role="status" aria-live="polite">
            Your changes are saved.
          </span>
        ) : null}
      </div>
    </form>
  );
}

interface ViewPreferenceProps<T extends string> {
  legend: string;
  name: string;
  value: T;
  onChange: (next: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
}

function ViewPreference<T extends string>({
  legend,
  name,
  value,
  onChange,
  options
}: ViewPreferenceProps<T>): ReactElement {
  // Phase 3.6 a11y C-4: native <input type="radio"> inside a fieldset/legend
  // for correct keyboard semantics + screen-reader announcement. Selected
  // state cued by 2px border + Check icon, not color alone.
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-text-secondary">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <label
              key={opt.value}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-input)] px-3 py-2 text-sm transition",
                "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-mint-glow",
                selected
                  ? "border-2 border-mint bg-mint-soft text-mint"
                  : "border-2 border-border-strong bg-bg-elevated text-text-secondary hover:border-border-active hover:text-text-primary"
              )}
            >
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={selected}
                onChange={() => onChange(opt.value)}
                className="sr-only"
              />
              {selected ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-mint" aria-hidden="true" />
              ) : null}
              <span>{opt.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
