// Phase 35 #42 — /admin/platform.
//
// External-service health rollup. RSC; reads from /api/admin/platform which
// rolls up DB ping + payment webhook freshness + procrastinate queue counts. The Web (Cloudflare) and API (Railway) "cards" are
// trivially derived: if you can see this page, both rendered, so they're
// green. We probe the FastAPI /health endpoint with a 2s budget anyway so
// the API card surfaces a real latency number.
//
// No write actions. The page is read-only diagnostic.

import type { ReactElement } from "react";
import { getPlatform, type PlatformOverview } from "@/lib/admin/client";
import { getApiBaseUrl } from "@/lib/env";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Tone = "ok" | "warn" | "down";

interface ApiProbe {
  status: number | null;
  latency_ms: number | null;
  reachable: boolean;
}

async function probeApi(): Promise<ApiProbe> {
  // probeApi tolerates an unset base in dev (returns "not reachable")
  // so the platform page doesn't crash without env wiring; getApiBaseUrl
  // will throw at module load in prod if the var is missing.
  let base: string;
  try {
    base = getApiBaseUrl();
  } catch {
    return { status: null, latency_ms: null, reachable: false };
  }
  if (!base) return { status: null, latency_ms: null, reachable: false };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2000);
  const t0 = Date.now();
  try {
    const res = await fetch(`${base}/health`, { signal: ctrl.signal, cache: "no-store" });
    return {
      status: res.status,
      latency_ms: Date.now() - t0,
      reachable: res.ok,
    };
  } catch {
    return { status: null, latency_ms: null, reachable: false };
  } finally {
    clearTimeout(t);
  }
}

function fmtIso(iso: string | null): string {
  return iso ? iso.slice(0, 19).replace("T", " ") : "-";
}

function relativeTime(iso: string | null): string {
  if (!iso) return "never";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return `${Math.round(ms / 1000)}s ago`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m ago`;
  if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)}h ago`;
  return `${Math.round(ms / 86_400_000)}d ago`;
}

function StatusDot({ tone }: { tone: Tone }): ReactElement {
  const color =
    tone === "ok" ? "bg-emerald-500" : tone === "warn" ? "bg-amber-400" : "bg-red-500";
  return (
    <span
      aria-label={`status ${tone}`}
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${color}`}
    />
  );
}

interface ServiceCardProps {
  name: string;
  tone: Tone;
  primary: string;
  secondary?: string;
  detail?: string;
}

function ServiceCard({ name, tone, primary, secondary, detail }: ServiceCardProps): ReactElement {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-bg-elevated p-4">
      <div className="flex items-center gap-2">
        <StatusDot tone={tone} />
        <h3 className="truncate text-sm font-semibold text-text-primary">{name}</h3>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="truncate text-2xl font-semibold leading-tight tracking-[-0.02em] text-text-primary md:text-[28px]">
          {primary}
        </span>
        {secondary ? (
          <span className="truncate font-mono text-xs text-text-secondary">{secondary}</span>
        ) : null}
      </div>
      {detail ? (
        <p className="truncate font-mono text-xs text-text-muted">{detail}</p>
      ) : null}
    </div>
  );
}

function dbTone(pingMs: number): Tone {
  if (pingMs < 200) return "ok";
  if (pingMs < 800) return "warn";
  return "down";
}

function apiTone(p: ApiProbe): Tone {
  if (!p.reachable) return "down";
  if (p.latency_ms !== null && p.latency_ms > 1500) return "warn";
  return "ok";
}

function paymentWebhookTone(webhook: PlatformOverview["payment_webhook"]): Tone {
  // Webhooks are sparse — green if we've seen any in 24h. If empty over 24h
  // we surface yellow ("no events" — could be quiet, could be misconfigured).
  if (webhook.count_24h > 0) return "ok";
  return "warn";
}

function queueTone(q: PlatformOverview["task_queue"]): Tone {
  if (q.stuck_doing > 0) return "down";
  if ((q.by_status["failed"] ?? 0) > 5) return "warn";
  return "ok";
}

export default async function PlatformPage(): Promise<ReactElement> {
  await requireAdmin();
  // Two probes in parallel. The api probe has its own 2s timeout; the DB
  // round-trip lives inside getPlatform and is bounded by the FastAPI
  // request budget.
  const [data, apiProbe] = await Promise.all([getPlatform(), probeApi()]);

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          Platform
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          External service health, refreshed every page load.
        </p>
      </header>

      {/* Core services. 2 cols on mobile, 4 on lg+. */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
        <ServiceCard
          name="Web (Cloudflare)"
          tone="ok"
          primary="Live"
          detail="If you see this page, the Worker rendered."
        />
        <ServiceCard
          name="API (Railway)"
          tone={apiTone(apiProbe)}
          primary={apiProbe.reachable ? `${apiProbe.latency_ms}ms` : "Down"}
          secondary={apiProbe.reachable && apiProbe.status ? `${apiProbe.status}` : undefined}
          detail={apiProbe.reachable ? "GET /health succeeded." : "Could not reach FastAPI /health."}
        />
        <ServiceCard
          name="DB (Supabase)"
          tone={dbTone(data.db.ping_ms)}
          primary={`${data.db.ping_ms}ms`}
          detail="SELECT 1 round-trip via pooler."
        />
        <ServiceCard
          name="Payment webhook"
          tone={paymentWebhookTone(data.payment_webhook)}
          primary={data.payment_webhook.latest ? relativeTime(data.payment_webhook.latest) : "no events"}
          secondary={`${data.payment_webhook.count_24h} in 24h`}
          detail={data.payment_webhook.latest ? `Last received ${fmtIso(data.payment_webhook.latest)}` : "No events recorded - payment volume can be quiet."}
        />
      </section>

      {/* Task queue. */}
      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-text-primary">Task queue</h2>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
          <ServiceCard
            name="Procrastinate"
            tone={queueTone(data.task_queue)}
            primary={`${data.task_queue.by_status["doing"] ?? 0} running`}
            detail={
              data.task_queue.stuck_doing > 0
                ? `${data.task_queue.stuck_doing} stuck >5min`
                : "No stuck workers."
            }
          />
          <ServiceCard
            name="Pending"
            tone="ok"
            primary={`${data.task_queue.by_status["todo"] ?? 0}`}
            detail="Waiting for a worker."
          />
          <ServiceCard
            name="Succeeded"
            tone="ok"
            primary={`${data.task_queue.by_status["succeeded"] ?? 0}`}
            detail="Lifetime - does not auto-clear."
          />
          <ServiceCard
            name="Failed"
            tone={(data.task_queue.by_status["failed"] ?? 0) > 5 ? "warn" : "ok"}
            primary={`${data.task_queue.by_status["failed"] ?? 0}`}
            detail="Past their retry budget."
          />
        </div>
      </section>
    </div>
  );
}
