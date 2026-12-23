"use client";

import {
  createContext,
  useContext,
  useMemo,
  useReducer,
  type Dispatch,
  type ReactElement,
  type ReactNode,
} from "react";
import type {
  CompareWizardError,
  CompareWizardState,
  HomeStore,
  ParsedMenu,
  WizardStep,
} from "./types";

export type CompareWizardAction =
  | { type: "set_home"; store: HomeStore }
  | { type: "clear_home" }
  | { type: "set_parse"; parsed: ParsedMenu }
  | { type: "set_email"; email: string }
  | { type: "set_submitting"; value: boolean }
  | { type: "set_error"; error: CompareWizardError | null }
  | { type: "goto_step"; step: WizardStep }
  | { type: "next_step" }
  | { type: "prev_step" }
  | { type: "reset" };

const blankState: CompareWizardState = {
  step: 1,
  homeStore: null,
  parsedMenu: null,
  email: "",
  submitting: false,
  error: null,
};

export interface CompareWizardSeed {
  homeStore?: HomeStore | null;
  email?: string | null;
}

function makeInitialState(seed?: CompareWizardSeed): CompareWizardState {
  return {
    ...blankState,
    homeStore: seed?.homeStore ?? null,
    email: seed?.email ?? "",
  };
}

function reducer(
  state: CompareWizardState,
  action: CompareWizardAction,
): CompareWizardState {
  switch (action.type) {
    case "set_home":
      return { ...state, homeStore: action.store, error: null };
    case "clear_home":
      return { ...state, homeStore: null };
    case "set_parse":
      return {
        ...state,
        parsedMenu: action.parsed,
        step: 2,
        error: null,
      };
    case "set_email":
      return { ...state, email: action.email };
    case "set_submitting":
      return { ...state, submitting: action.value };
    case "set_error":
      return { ...state, error: action.error };
    case "goto_step":
      return { ...state, step: action.step };
    case "next_step":
      return { ...state, step: Math.min(state.step + 1, 3) as WizardStep };
    case "prev_step":
      return { ...state, step: Math.max(state.step - 1, 1) as WizardStep };
    case "reset":
      return blankState;
    default:
      return state;
  }
}

interface ContextShape {
  state: CompareWizardState;
  dispatch: Dispatch<CompareWizardAction>;
}

const CompareWizardContext = createContext<ContextShape | null>(null);

export function CompareWizardProvider({
  children,
  seed,
}: {
  children: ReactNode;
  seed?: CompareWizardSeed;
}): ReactElement {
  // Memoize the initial state so each render of the parent doesn't re-seed
  // the reducer (which would clobber user edits mid-flow).
  const initial = useMemo(() => makeInitialState(seed), [seed]);
  const [state, dispatch] = useReducer(reducer, initial);
  return (
    <CompareWizardContext.Provider value={{ state, dispatch }}>
      {children}
    </CompareWizardContext.Provider>
  );
}

export function useCompareWizard(): ContextShape {
  const ctx = useContext(CompareWizardContext);
  if (!ctx) {
    throw new Error(
      "useCompareWizard must be used inside CompareWizardProvider",
    );
  }
  return ctx;
}
