"use client";

import { Check, Palette } from "lucide-react";
import { useState, type ReactElement } from "react";
import { cn } from "@/lib/cn";
import { useTheme } from "@/lib/theme";
import { THEMES, THEME_SWATCHES, type Theme } from "@/lib/tokens";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function ThemeToggle(): ReactElement {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const currentSwatch = THEME_SWATCHES[theme];

  function handleSelect(next: Theme): void {
    setTheme(next);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Change theme (current: ${theme})`}
          className="gap-2"
        >
          <Palette className="h-4 w-4" aria-hidden="true" />
          <span className="hidden md:inline">{currentSwatch.label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-1" aria-label="Theme picker">
        <ul role="listbox" aria-label="Themes" className="flex flex-col">
          {THEMES.map((t) => {
            const swatch = THEME_SWATCHES[t];
            const selected = t === theme;
            return (
              <li key={t}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => handleSelect(t)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-[var(--radius-input)] px-2.5 py-2 text-left text-sm text-text-primary",
                    "hover:bg-surface-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow",
                    selected && "bg-mint-soft text-mint"
                  )}
                >
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-full border border-border"
                    style={{ background: swatch.bg }}
                    aria-hidden="true"
                  >
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ background: swatch.accent }}
                    />
                  </span>
                  <span className="flex-1">{swatch.label}</span>
                  {selected ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
