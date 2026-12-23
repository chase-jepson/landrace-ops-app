"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { ProgressPanel } from "@/components/compare/ProgressPanel";
import { ApiError, fetchRunSnapshot } from "@/lib/compare/api";
import {
  computeEtaText,
  isTerminalStatus,
  stepTextFromStatus,
  type EtaSample,
  type RunSnapshot,
} from "@/lib/compare/progress";

interface ProcessingClientProps {
  runId: string;
}

const POLL_INTERVAL_MS = 2000;
const ETA_WINDOW = 3;

/**
 * Owns the poll loop for /market-scan/processing/[id]. Polls GET
 * /api/compare/runs/{id} every 2s via @tanstack/react-query, pauses when
 * the browser tab is hidden, stops on terminal status (completed / failed
 * / refunded) or 404, and navigates to Plan 32-13's /market-scan/report/[id]
 * when the run finishes.
 */
export function ProcessingClient({ runId }: ProcessingClientProps): ReactElement {
  const router = useRouter();
  const [tabVisible, setTabVisible] = useState<boolean>(() => {
    if (typeof document === "undefined") return true;
    return !document.hidden;
  });
  const [notFound, setNotFound] = useState(false);
  const etaHistoryRef = useRef<EtaSample[]>([]);
  const navigatedRef = useRef(false);

  // Pause polling when the tab is hidden (T-31-14-03 / T-31-14-05 DoS mitigation).
  useEffect(() => {
    if (typeof document === "undefined") return;
    function onVisibilityChange(): void {
      setTabVisible(!document.hidden);
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  const query = useQuery<RunSnapshot, ApiError>({
    queryKey: ["compare-run", runId],
    queryFn: ({ signal }) => fetchRunSnapshot(runId, signal),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      if (s && isTerminalStatus(s)) return false;
      return POLL_INTERVAL_MS;
    },
    refetchIntervalInBackground: false,
    enabled: !notFound && tabVisible,
    retry: (count, err) => {
      if (err instanceof ApiError && err.status === 404) return false;
      return count < 2;
    },
  });

  // Terminal 404, stop polling and render the friendly not-found state.
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 404) {
      setNotFound(true);
    }
  }, [query.error]);

  // Keep a rolling window of samples so computeEtaText has something to work with.
  useEffect(() => {
    const data = query.data;
    if (!data) return;
    etaHistoryRef.current = [
      ...etaHistoryRef.current,
      { t: Date.now(), completed: data.competitors_completed },
    ].slice(-ETA_WINDOW);
  }, [query.data?.competitors_completed, query.data]);

  // Terminal status, navigate to Plan 32-13's report page.
  useEffect(() => {
    if (!query.data) return;
    if (navigatedRef.current) return;
    if (isTerminalStatus(query.data.status)) {
      navigatedRef.current = true;
      router.replace(`/market-scan/report/${runId}`);
    }
  }, [query.data?.status, query.data, router, runId]);

  if (notFound) {
    return (
      <p className="text-sm leading-6 text-text-primary" role="alert">
        We couldn&apos;t find this run.{" "}
        <a
          href="/market-scan"
          className="font-medium text-mint underline underline-offset-2 hover:text-mint-muted"
        >
          Start a new one
        </a>
        .
      </p>
    );
  }

  if (!query.data) {
    return (
      <ProgressPanel
        stepText="Processing your report…"
        completed={0}
        total={0}
        etaText="This page updates by itself until the report is ready"
      />
    );
  }

  const snap = query.data;
  const stepText = stepTextFromStatus(snap);
  const etaText = computeEtaText(etaHistoryRef.current, snap.total_competitors);

  return (
    <ProgressPanel
      stepText={stepText}
      completed={snap.competitors_completed}
      total={snap.total_competitors}
      etaText={etaText}
    />
  );
}
