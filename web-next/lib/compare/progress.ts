// Pure helpers used by the /market-scan/processing page + ProgressPanel.
// Unit-testable, no DOM, no fetch, no navigation.
//
// Plan 32-14. The Plan 32-07 status route returns this shape (see
// api/schemas/compare.py::RunStatusResponse). `step` and `eta_seconds` are
// reserved, Plan 32-10 currently returns `null` for both; we compute our
// own ETA client-side from a rolling 3-sample window of competitors_completed.

export type RunStatusValue =
  | "pending"
  | "paid"
  | "reading"
  | "scoring"
  | "completed"
  | "failed"
  | "refunded";

export type RunStepValue =
  | "queued"
  | "selecting_cohort"
  | "reading"
  | "scoring"
  | "persisting"
  | "notifying"
  | "done";

export interface RunSnapshot {
  run_id: string;
  status: RunStatusValue;
  competitors_completed: number;
  total_competitors: number;
  /** Plan 32-10 writes this; may be null when the pipeline hasn't stamped it yet. */
  step?: RunStepValue | null;
  /** Backend-computed ETA in seconds; null today. */
  eta_seconds?: number | null;
  /** true when the run has crossed the Stripe paywall. */
  is_paid?: boolean;
  /** Present on completed runs; null while still running. */
  report_url?: string | null;
}

const STEP_COPY: Record<RunStepValue, string> = {
  queued: "Processing your report…",
  selecting_cohort: "Picking the 10 nearest competitors…",
  reading: "Analyzing competitor menus…",
  scoring: "Scoring the 8 dimensions…",
  persisting: "Saving your report…",
  notifying: "Wrapping up…",
  done: "Done.",
};

const STATUS_FALLBACK_COPY: Record<RunStatusValue, string> = {
  pending: "Processing your report…",
  paid: "Processing your report…",
  reading: "Analyzing competitor menus…",
  scoring: "Scoring the 8 dimensions…",
  completed: "Done.",
  failed: "Run didn't complete.",
  refunded: "Run didn't complete.",
};

/**
 * Returns user-facing step text for the current run snapshot.
 *
 * Preferred source is `snap.step` (Plan 32-10 writes the pipeline marker).
 * When `step` is "reading" AND we have a total, we upgrade the copy to the
 * granular "Analyzing competitor N of T…" form (UI-SPEC Surface 2).
 *
 * Fallback: when `step` is null (Plan 32-10 hasn't stamped it yet), derive
 * copy from `status` alone.
 */
export function stepTextFromStatus(snap: RunSnapshot): string {
  if (snap.step === "reading" && snap.total_competitors > 0) {
    const n = Math.max(1, Math.min(snap.total_competitors, snap.competitors_completed + 1));
    return `Analyzing competitor ${n} of ${snap.total_competitors}…`;
  }
  if (snap.step && snap.step in STEP_COPY) {
    return STEP_COPY[snap.step];
  }
  if (snap.status === "reading" && snap.total_competitors > 0) {
    const n = Math.max(1, Math.min(snap.total_competitors, snap.competitors_completed + 1));
    return `Analyzing competitor ${n} of ${snap.total_competitors}…`;
  }
  return STATUS_FALLBACK_COPY[snap.status] ?? "Working on it…";
}

/**
 * Clamped integer percent 0-100. Guards against divide-by-zero.
 */
export function progressPct(completed: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((completed / total) * 100)));
}

export interface EtaSample {
  /** ms since epoch */
  t: number;
  /** competitors_completed at that sample */
  completed: number;
}

const FALLBACK_ETA = "This job can take about 10 minutes to finish processing";

/**
 * Compute human-readable ETA from a rolling sample window.
 *
 * Strategy: rate = (last.completed - first.completed) / (last.t - first.t).
 * remaining seconds = (total - last.completed) / rate.
 *
 * When we don't have enough samples or the rate is 0 (no progress yet),
 * fall back to the FALLBACK_ETA copy.
 */
export function computeEtaText(
  samples: EtaSample[],
  total: number,
  _nowMs: number = Date.now(),
): string {
  if (samples.length < 2 || total <= 0) return FALLBACK_ETA;
  const last = samples[samples.length - 1];
  const first = samples[0];
  const dtSec = Math.max(0.001, (last.t - first.t) / 1000);
  const dc = Math.max(0, last.completed - first.completed);
  if (dc === 0) return FALLBACK_ETA;
  const perSec = dc / dtSec;
  if (perSec <= 0) return FALLBACK_ETA;
  const remaining = Math.max(0, total - last.completed);
  if (remaining === 0) return "Less than a minute remaining";
  const secsLeft = remaining / perSec;
  if (secsLeft < 60) return "Less than a minute remaining";
  const mins = Math.round(secsLeft / 60);
  return `About ${mins} minute${mins === 1 ? "" : "s"} remaining`;
}

/**
 * Terminal = polling should stop. Matches Plan 32-14 spec: completed, failed,
 * refunded halt the polling loop. (Plan 32-07 today uses `completed` and
 * `refunded`; `failed` is forward-compat per D-28 quality gate.)
 */
export function isTerminalStatus(status: RunStatusValue): boolean {
  return status === "completed" || status === "failed" || status === "refunded";
}
