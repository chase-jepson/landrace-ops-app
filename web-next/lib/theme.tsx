"use client";

import { createContext, useCallback, useContext, useState, type ReactElement, type ReactNode } from "react";
import { DEFAULT_THEME, THEMES, type Theme } from "@/lib/tokens";

export { THEMES, DEFAULT_THEME, type Theme };

interface ThemeContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

interface ThemeProviderProps {
  initialTheme: Theme;
  children: ReactNode;
}

export function ThemeProvider({ initialTheme, children }: ThemeProviderProps): ReactElement {
  const [theme, setThemeState] = useState<Theme>(initialTheme);

  const setTheme = useCallback((next: Theme): void => {
    if (!(THEMES as readonly string[]).includes(next)) return;
    setThemeState(next);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", next);
      // Non-httpOnly cookie per CONTEXT D-04 amendment 2026-04-21:
      // samesite=lax, path=/, 1-year max-age. Secure flag only in production (https).
      const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; secure" : "";
      document.cookie = `canna_theme=${next}; path=/; max-age=31536000; samesite=lax${secure}`;
    }
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem("canna_theme", next);
      } catch {
        /* quota exceeded / private mode, DOM attr + cookie still win */
      }
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}
