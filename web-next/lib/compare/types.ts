// Shared TypeScript contracts for the /market-scan compare wizard.
// Plan 32-12. Consumers: Plan 32-13 (report views), Plan 32-14 (processing page)
// may extend this module.

export interface HomeStore {
  id: string;
  name: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
}

export interface ParsedMenu {
  parse_id: string;
  product_count: number;
}

/** 1 = Menu, 2 = Review, 3 = Queue. */
export type WizardStep = 1 | 2 | 3;

export interface CompareWizardError {
  code: string;
  message: string;
}

export interface CompareWizardState {
  step: WizardStep;
  homeStore: HomeStore | null;
  parsedMenu: ParsedMenu | null;
  email: string;
  submitting: boolean;
  error: CompareWizardError | null;
}

export interface CreateRunResponse {
  run_id: string;
  status: "pending";
  checkout_url: string | null;
}

export interface RunStatus {
  status: string;
  competitors_completed: number;
  total_competitors: number;
}
