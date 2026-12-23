"use client";

import { Loader2, MapPin } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import {
  ApiError,
  ingestMenuByDispensary,
  searchHomeStores,
} from "@/lib/compare/api";
import { useCompareWizard } from "@/lib/compare/state";
import type { HomeStore } from "@/lib/compare/types";

const SEARCH_DEBOUNCE_MS = 300;
const MIN_QUERY_LENGTH = 3; // the API returns nothing for a shorter query
const HOW_TO_ADD_A_MENU =
  "Put a CSV file in the menus folder and set the store's menu_url to local://<file>.csv. The README has the steps.";

export function MenuStep(): ReactElement {
  const { state, dispatch } = useCompareWizard();
  const [reading, setReading] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);

  const onPick = useCallback(
    (store: HomeStore) => {
      dispatch({ type: "set_home", store });
      setMenuError(null);
    },
    [dispatch],
  );

  const onClearStore = useCallback(() => {
    dispatch({ type: "clear_home" });
    setMenuError(null);
  }, [dispatch]);

  const onNext = useCallback(async () => {
    if (!state.homeStore) return;
    setReading(true);
    setMenuError(null);
    try {
      const parsed = await ingestMenuByDispensary(state.homeStore.id);
      // set_parse advances the wizard to the Review step.
      dispatch({ type: "set_parse", parsed });
    } catch (e) {
      let msg: string;
      if (e instanceof ApiError) {
        if (e.code === "no_menu_url") {
          msg = `This store has no menu file yet. ${HOW_TO_ADD_A_MENU}`;
        } else if (e.code === "ingest_failed") {
          msg = `We couldn't read this store's menu file. ${e.message}`;
        } else {
          msg = `We couldn't get the menu (${e.status}): ${e.message}`;
        }
      } else {
        msg =
          "Network hiccup reading the menu. Wait a moment and click Next again.";
      }
      setMenuError(msg);
      setReading(false);
    }
  }, [state.homeStore, dispatch]);

  if (reading) {
    return <ReadingMenuView />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="menu-email"
          className="text-xs font-medium text-text-secondary"
        >
          Email for your report
        </label>
        <input
          id="menu-email"
          type="email"
          placeholder="you@store.com"
          value={state.email}
          onChange={(e) => dispatch({ type: "set_email", email: e.target.value })}
          className="w-full rounded-[var(--radius-input)] border border-border bg-bg-elevated px-4 py-2 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-border-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        />
      </div>

      {state.homeStore ? (
        <SelectedStoreCard store={state.homeStore} onClear={onClearStore} />
      ) : (
        <StoreSearch onPick={onPick} />
      )}

      {menuError ? (
        <p role="alert" className="text-xs text-destructive">
          {menuError}
        </p>
      ) : null}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onNext}
          disabled={!state.homeStore || state.email.trim() === ""}
          className="inline-flex min-w-[88px] items-center justify-center gap-2 rounded-[var(--radius-input)] border border-mint-glow px-5 py-2 text-sm text-mint transition hover:bg-mint-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}

function ReadingMenuView(): ReactElement {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
      <Loader2
        className="h-10 w-10 animate-spin text-mint"
        aria-hidden="true"
      />
      <p className="text-base font-medium text-text-primary">Reading menu</p>
    </div>
  );
}

function SelectedStoreCard({
  store,
  onClear,
}: {
  store: HomeStore;
  onClear: () => void;
}): ReactElement {
  const where = [store.city, store.state].filter(Boolean).join(", ");
  return (
    <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-3">
      <div className="flex items-center gap-2 text-sm text-text-primary">
        <MapPin className="h-4 w-4 text-mint" aria-hidden="true" />
        <span>
          Reporting against: {store.name}
          {where ? `, ${where}` : ""}
        </span>
      </div>
      <button
        type="button"
        onClick={onClear}
        className="text-xs text-text-secondary underline hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
      >
        Change store
      </button>
    </div>
  );
}

function StoreSearch({
  onPick,
}: {
  onPick: (store: HomeStore) => void;
}): ReactElement {
  const [query, setQuery] = useState("");
  // null = no search has finished for the current text.
  const [results, setResults] = useState<HomeStore[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setResults(null);
      setSearchError(null);
      return;
    }
    const handle = setTimeout(async () => {
      abortRef.current?.abort();
      const ctl = new AbortController();
      abortRef.current = ctl;
      setSearching(true);
      setSearchError(null);
      try {
        const r = await searchHomeStores(trimmed, ctl.signal);
        setResults(r.results);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setSearchError(e instanceof ApiError ? e.message : "Search failed");
        setResults(null);
      } finally {
        setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [query]);

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor="store-search"
        className="text-xs font-medium text-text-secondary"
      >
        Select your dispensary
      </label>
      <input
        id="store-search"
        type="search"
        placeholder="Store name or city"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="rounded-[var(--radius-input)] border border-border bg-bg-elevated px-4 py-2 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-border-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
      />
      {searching ? (
        <p className="text-xs text-text-muted">Searching…</p>
      ) : null}
      {searchError ? (
        <p role="alert" className="text-xs text-destructive">
          {searchError}
        </p>
      ) : null}
      {results?.length === 0 && !searching ? (
        <p className="text-xs text-text-secondary">
          No store with a menu matches. To add a menu: {HOW_TO_ADD_A_MENU}
        </p>
      ) : null}
      {results && results.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onPick(r)}
                className="flex w-full items-center justify-between rounded-[var(--radius-card)] border border-border bg-bg-elevated px-3 py-2 text-left text-sm text-text-primary transition hover:border-mint-glow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
              >
                <span>{r.name}</span>
                <span className="text-xs text-text-muted">
                  {[r.city, r.state].filter(Boolean).join(", ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
