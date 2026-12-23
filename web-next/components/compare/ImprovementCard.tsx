"use client";

import { useState, type ReactElement } from "react";
import {
  DIMENSION_LABELS,
  type DimensionKey,
  type ImprovementEntry,
} from "@/lib/compare/report";
import { getApiBaseUrl } from "@/lib/env";
import { createBrowserClient } from "@/lib/supabase-browser";

export interface ImprovementCardProps {
  entry: ImprovementEntry;
  // Issue #130: when both runId and cardIndex are provided, the card
  // renders a Download CSV button that hits the per-improvement export
  // endpoint. Omitted on the print/PDF view, where buttons are stripped.
  runId?: string;
  cardIndex?: number;
}

// Dimensions that the backend exporter can produce a CSV for. Matches
// `gap_kind_for_card` in api/services/scoring/csv_export.py.
const EXPORTABLE_DIMENSIONS: ReadonlySet<string> = new Set([
  "metadata_completeness",
  "polish_hygiene",
  "content_quality",
  "compliance_signals",
  "pricing_competitiveness",
]);

// Iter 59 - estimated time-to-fix per dimension. Derived from how the
// fix actually flows in real ops:
//   - data attribution (metadata, compliance, polish): a sprint.
//   - copy work (content): drag, copy is a function of catalog size.
//   - pricing: leadership decision, cycles fast once approved.
//   - merchandising / breadth: 1-2 quarters for vendor sourcing.
//
// Issue #85: split into duration + owner so each row reads as two
// scannable fields instead of one parenthetical jam.
//
// Issues #157, #221 (PR 4.2): owner names now point to real seats from
// a typical store org chart (Buyer, Inventory
// Manager, Compliance Manager, Lead Budtender, Assistant Manager) so a
// GM can delegate immediately. Each card also carries a first checkpoint
// date.
//
// Issue #290: Tier 1/2 single-store operators (which is who buys this
// report) don't have a Marketing seat and don't task Lead Budtender
// with content production - that is a customer-experience role. The owner pool for single-store cards is
// GM, Owner-operator, Buyer, BoH Lead, Inventory Manager, Compliance
// Officer. Strip Marketing + Lead Budtender from the defaults.
interface EffortMeta {
  duration: string;
  owner: string;
  checkpoint: string;
}
const EFFORT_BY_DIM: Record<DimensionKey, EffortMeta> = {
  metadata_completeness: {
    duration: "1-2 weeks",
    owner: "Inventory Manager + IT/POS lead",
    checkpoint: "First checkpoint: end of week 1",
  },
  content_quality: {
    duration: "2-4 weeks",
    // Issue #290: descriptions + naming work is receiving / labeling
    // ground truth combined with the GM's final-pass review. Single-
    // store operators don't have a Marketing seat, and
    // content production is not a Lead Budtender job.
    owner: "BoH Lead + GM review",
    checkpoint: "First checkpoint: end of week 2",
  },
  pricing_competitiveness: {
    duration: "1 week",
    owner: "Buyer (with GM weekly walk)",
    checkpoint: "First checkpoint: end of week 1",
  },
  polish_hygiene: {
    duration: "1-2 weeks",
    owner: "Assistant Manager",
    checkpoint: "First checkpoint: end of week 1",
  },
  catalog_breadth: {
    duration: "4-12 weeks",
    owner: "Buyer (with GM weekly walk)",
    checkpoint: "First checkpoint: end of week 2",
  },
  freshness_activity: {
    duration: "Recurring (weekly)",
    owner: "Inventory Manager",
    checkpoint: "First checkpoint: end of week 1",
  },
  merchandising: {
    duration: "4-8 weeks",
    owner: "Buyer (with GM weekly walk)",
    checkpoint: "First checkpoint: end of week 2",
  },
  compliance_signals: {
    duration: "1-2 weeks",
    // Issue #286: actions on this dimension are pulling THC% from
    // manufacturer COAs into the POS and uploading COA PDFs to the menu
    // CDN. That's receiving / inventory work, not compliance-officer
    // work (Metrc, agent cards, SOPs). The honest owner is BoH.
    owner: "BoH Lead + Inventory Manager",
    checkpoint: "First checkpoint: end of week 1",
  },
};

/**
 * ImprovementCard: one actionable recommendation with projected uplift.
 *
 * Issue #51: backend (api/services/scoring/improvements.py) now persists
 * full {title, observation, action, estimated_impact, severity}. Legacy
 * {headline, uplift_points, overall_impact, effort_label} kept as a fallback
 * so older reports still render.
 */
export function ImprovementCard({
  entry,
  runId,
  cardIndex,
}: ImprovementCardProps): ReactElement {
  const dimKey = entry.dimension as DimensionKey | undefined;
  const dimLabel = dimKey ? (DIMENSION_LABELS[dimKey] ?? String(dimKey)) : "";
  const headline = entry.title ?? entry.headline ?? "";
  const impact =
    entry.estimated_impact ??
    entry.overall_impact ??
    entry.uplift_points ??
    null;
  const severity = entry.severity ?? null;
  // Issue #326: gate the Download CSV affordance on csv_predicted_count
  // when the backend supplied it. The legacy flow rendered the button
  // on every exportable-dimension card and only surfaced an empty CSV
  // via a 404 after download - operators read 'Full list of N SKUs'
  // then clicked through to a broken endpoint. When csv_predicted_count
  // is 0 we hide the button entirely; legacy reports without the field
  // fall back to the dimension-only gate.
  const csvPredictedCount = entry.csv_predicted_count;
  const csvCountUnknown = typeof csvPredictedCount !== "number";
  const csvHasRows = !csvCountUnknown && csvPredictedCount > 0;
  const csvAvailable =
    typeof runId === "string" &&
    typeof cardIndex === "number" &&
    typeof dimKey === "string" &&
    EXPORTABLE_DIMENSIONS.has(dimKey) &&
    (csvHasRows || csvCountUnknown);
  return (
    <article
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6 break-inside-avoid"
      data-testid="improvement-card"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-lg leading-7 font-semibold text-text-primary">
          {headline}
        </h3>
        {severity ? <SeverityBadge severity={severity} /> : null}
      </header>
      {/*
        Issue #310: two-liner. Moves / Protects on one
        row, Proof number on the next. Hidden when the backend hasn't
        populated them (legacy persisted reports) so the card layout
        stays clean instead of rendering empty fields.
      */}
      {entry.moves_kpi && entry.protects_kpi ? (
        <dl
          className="flex flex-col gap-1 rounded-[var(--radius-input)] border border-border bg-bg-base px-3 py-2 text-xs leading-5"
          data-testid="kpi-triad"
        >
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-medium text-mint">Moves:</span>
            <span className="text-text-primary">{entry.moves_kpi}</span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-medium text-text-secondary">
              Protects:
            </span>
            <span className="text-text-primary">{entry.protects_kpi}</span>
          </div>
          {entry.proof_number ? (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-medium text-text-secondary">
                Proof number:
              </span>
              <span className="text-text-primary">{entry.proof_number}</span>
            </div>
          ) : null}
        </dl>
      ) : null}
      {entry.observation ? (
        <p className="text-sm leading-6 text-text-primary">
          {entry.observation}
        </p>
      ) : null}
      {entry.action ? (
        <p className="text-sm leading-6 text-text-secondary">
          <span className="font-medium text-text-primary">
            Recommended action:{" "}
          </span>
          {entry.action}
        </p>
      ) : null}
      {/*
        Issue #309: 'Cut to fund / what this displaces' line. Sits
        directly under the action so the cut discipline reads at the
        same altitude as the add. Only set on add-SKU dimensions; the
        backend skips the field on quality / hygiene cards.
      */}
      {entry.displaces ? (
        <p
          className="text-sm leading-6 text-text-secondary"
          data-testid="improvement-displaces"
        >
          <span className="font-medium text-text-primary">
            Cut to fund:{" "}
          </span>
          {entry.displaces}
        </p>
      ) : null}
      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs leading-5 text-text-secondary">
        {dimLabel ? <span>{dimLabel}</span> : null}
        {typeof impact === "number" ? (
          <span className="text-mint">
            +{impact.toFixed(1)} pts overall
          </span>
        ) : null}
        {/*
          Issue #314: split 'Effort' into focused-work hours
          (analyst_hours) and calendar wait (data_window_days). The
          single 'Effort: 1 week' label conflated a 1-2 hour pricing
          decision with a 30-day sell-through wait, so operators sized
          capacity against the wrong number. Falls back to the legacy
          duration label when the new fields are absent (older reports).
        */}
        {typeof entry.analyst_hours === "number" ? (
          <>
            <span>
              Focused work: {entry.analyst_hours}
              {entry.analyst_hours === 1 ? " hour" : " hours"}
            </span>
            {typeof entry.data_window_days === "number" &&
            entry.data_window_days > 0 ? (
              <span>
                Data window: {entry.data_window_days}
                {entry.data_window_days === 1 ? " day" : " days"}
              </span>
            ) : null}
            {dimKey ? (
              <span>Owner: {EFFORT_BY_DIM[dimKey].owner}</span>
            ) : null}
          </>
        ) : entry.effort_label ? (
          <span>Effort: {entry.effort_label}</span>
        ) : dimKey ? (
          <>
            <span>Effort: {EFFORT_BY_DIM[dimKey].duration}</span>
            <span>Owner: {EFFORT_BY_DIM[dimKey].owner}</span>
          </>
        ) : null}
        {csvAvailable && runId !== undefined && cardIndex !== undefined ? (
          <DownloadCsvButton runId={runId} cardIndex={cardIndex} />
        ) : null}
      </footer>
      {/*
        Issues #157, #221 (PR 4.2): one-line first-checkpoint subtitle so
        each action plan row carries a checkpoint. Suppressed when the backend supplies its own effort_label
        (those reports are pre-PR-4.2 and use the legacy single-string
        format; we do not want to retro-fit a checkpoint we did not pick).
      */}
      {!entry.effort_label && dimKey ? (
        <p
          className="text-xs leading-5 text-text-secondary"
          data-testid="improvement-checkpoint"
        >
          {EFFORT_BY_DIM[dimKey].checkpoint}
        </p>
      ) : null}
    </article>
  );
}

function DownloadCsvButton({
  runId,
  cardIndex,
}: {
  runId: string;
  cardIndex: number;
}): ReactElement {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDownload = async (): Promise<void> => {
    setError(null);
    setPending(true);
    try {
      const supabase = createBrowserClient();
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const headers: Record<string, string> = {};
      if (token) {
        headers.authorization = `Bearer ${token}`;
      }
      const r = await fetch(
        `${getApiBaseUrl()}/api/compare/runs/${encodeURIComponent(
          runId,
        )}/improvements/${cardIndex}/csv`,
        { headers, credentials: "include" },
      );
      if (!r.ok) {
        throw new Error(`HTTP ${r.status}`);
      }
      const blob = await r.blob();
      const filenameMatch = /filename=\"?([^\";]+)\"?/.exec(
        r.headers.get("content-disposition") ?? "",
      );
      const filename = filenameMatch?.[1] ?? `market-scan-${runId}.csv`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed");
    } finally {
      setPending(false);
    }
  };

  return (
    <span className="ml-auto flex items-center gap-2 print:hidden">
      <button
        type="button"
        onClick={handleDownload}
        disabled={pending}
        className="rounded-[var(--radius-input)] border border-border px-2 py-1 text-xs leading-4 text-text-secondary hover:border-border-active hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-60"
        data-testid="improvement-csv-button"
      >
        {pending ? "Preparing..." : "Download affected SKUs (CSV)"}
      </button>
      {error ? (
        <span className="text-xs text-text-secondary">{error}</span>
      ) : null}
    </span>
  );
}

// Issue #65: severity tier rules.
//   high   = +2.0+ pts overall, or any disclosure flag — solid mint pill.
//   medium = +1.0 to +2.0 pts overall — outlined accent.
//   low    = under +1.0 pts overall — muted outline.
function SeverityBadge({
  severity,
}: {
  severity: "high" | "medium" | "low";
}): ReactElement {
  const tone =
    severity === "high"
      ? "bg-mint text-text-primary"
      : severity === "medium"
      ? "bg-mint-soft text-mint border border-mint-glow"
      : "bg-bg-elevated text-text-secondary border border-border";
  const label =
    severity === "high"
      ? "High"
      : severity === "medium"
      ? "Medium"
      : "Low";
  return (
    <span
      className={`rounded-[var(--radius-pill)] px-2 py-0.5 text-xs leading-5 font-medium ${tone}`}
      title={
        severity === "high"
          ? "High impact: 2+ point lift or critical disclosure gap"
          : severity === "medium"
          ? "Medium impact: 1-2 point projected lift"
          : "Low impact: under 1 point projected lift"
      }
    >
      {label}
    </span>
  );
}
