// Phase 33-15 Task 1 — typed admin client wrappers for /api/admin/*.
//
// Server-only module. Every admin RSC page imports from here to fetch KPI
// rollups and (forward-looking) feature-flag rows from the FastAPI admin
// router (api/routers/admin.py, mounted in api/main.py).
//
// Auth model: each call attaches the user's Supabase access token as a
// Bearer header. The FastAPI `require_admin` dependency verifies the token
// and re-checks user_profiles.role server-side. The Next.js (admin) layout
// ALREADY ran requireAdmin() before any of these calls fire, so we can rely
// on the session being present. If the session is somehow missing, throwing
// is the right behavior — the layout's notFound() would have already
// rendered 404 by then.
//
// `import "server-only"` is REQUIRED. The CI guard
// `scripts/assert_admin_isolation.ts` walks every "use client" module and
// fails the build if any reachable module lives under web-next/lib/admin/**.
import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { buildQuery } from "@/lib/url";

import { getApiBaseUrl } from "@/lib/env";
const API_BASE = getApiBaseUrl();

async function authHeaders(): Promise<Record<string, string>> {
  // Supabase SSR on OpenNext / Cloudflare Workers: getSession() can return
  // null even with valid cookies because @supabase/ssr lazy-hydrates the
  // session. Calling getUser() first forces a server-validated load and
  // populates the internal session cache - then getSession() returns the
  // hydrated session with a usable access_token. Documented pattern for
  // SSR/edge contexts where the session ref isn't seeded by middleware.
  const supabase = await createServerClient();
  await supabase.auth.getUser();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("admin client: no session token");
  return { authorization: `Bearer ${token}` };
}

export interface KpiSparkPoint {
  bucket: string;
  value: number;
}

// Mirrors api/schemas/admin.py::KPIResponse exactly. Plan 33-09 shipped the
// 8 counters; sparklines are NOT yet emitted by the API and default to []
// here so KPICard renders the empty 40px slot without complaining.
export interface KpisResponse {
  today_events: number;
  errors_24h: number;
  active_users_24h: number;
  signups_today: number;
  revenue_today_cents: number;
  runs_today: number;
  lessons_today: number;
  // Forward-looking: Plan 33-04/05 will emit hourly buckets per metric. Until
  // then the page treats sparklines as optional decoration.
  sparklines?: Record<string, KpiSparkPoint[]>;
}

export async function getAdminKpis(): Promise<KpisResponse> {
  const res = await fetch(`${API_BASE}/api/admin/kpis`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`getAdminKpis: ${res.status}`);
  return res.json() as Promise<KpisResponse>;
}

// Forward-looking shape — feature flags are currently managed via the
// Supabase server action in app/(admin)/admin/feature-flags/actions.ts, NOT
// via FastAPI. listFlags / patchFlag are declared here so a future
// /api/admin/flags router can drop in without changing the call sites.
export interface FeatureFlag {
  key: string;
  value: unknown;
  description: string | null;
  updated_at: string;
  updated_by: string | null;
}

export async function listFlags(): Promise<{ items: FeatureFlag[] }> {
  const res = await fetch(`${API_BASE}/api/admin/flags`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`listFlags: ${res.status}`);
  return res.json() as Promise<{ items: FeatureFlag[] }>;
}

export async function patchFlag(key: string, value: unknown): Promise<FeatureFlag> {
  const res = await fetch(`${API_BASE}/api/admin/flags/${encodeURIComponent(key)}`, {
    method: "PATCH",
    headers: { ...(await authHeaders()), "Content-Type": "application/json" },
    body: JSON.stringify({ value })
  });
  if (!res.ok) throw new Error(`patchFlag: ${res.status}`);
  return res.json() as Promise<FeatureFlag>;
}

// ---------------------------------------------------------------------------
// Phase 33-16 — per-tool metrics, user list, and user 360 timeline.
// ---------------------------------------------------------------------------

/**
 * Build a query string from a record, skipping undefined/empty values.
 * Returns the body without a leading `?` (callers prepend one themselves).
 * Implementation lives in `lib/url.ts` so it stays in lock-step with
 * `lib/api.ts`'s public-API serialiser (review M-6 02-typescript).
 */
const qs = (opts: Record<string, string | number | undefined>): string =>
  buildQuery(opts);

export type Tool = "compare" | "training" | "website";

/** Single event row returned by GET /api/admin/tools and /api/admin/users/{id}/timeline. */
export interface ToolEventRow {
  id: string;
  occurred_at: string;
  event_type: string;
  user_id: string | null;
  user_email: string | null;
  properties: Record<string, unknown>;
}

export interface ToolMetrics {
  tool: Tool;
  /** event_type -> count (last 24h). */
  kpis: Record<string, number>;
  recent: ToolEventRow[];
  next_cursor: string | null;
}

export async function getToolMetrics(
  tool: Tool,
  cursor?: string
): Promise<ToolMetrics> {
  const query = qs({ tool, cursor });
  const res = await fetch(`${API_BASE}/api/admin/tools?${query}`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`getToolMetrics: ${res.status}`);
  return res.json() as Promise<ToolMetrics>;
}

/** Single row returned by GET /api/admin/users.
 *
 *  Supersedes the bare UserOut shape from 33-09 by adding three derived
 *  columns the FastAPI handler now joins in: last_active_at, tools_used,
 *  total_spend_cents. The original `created_at` is exposed as `signup_at`
 *  to match the UI vocabulary.
 */
export interface UserRow {
  id: string;
  email: string;
  display_name: string | null;
  role: string | null;
  signup_at: string;
  last_active_at: string | null;
  tools_used: string[];
  total_spend_cents: number;
}

// Adapter shape — what FastAPI's GET /api/admin/users returns. Wave 10
// (ECC database/M-9) widened UserOut to include the three derived columns
// from public.user_metrics, so listUsers no longer falls back to null/0.
interface RawUserOut {
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: string | null;
  created_at: string | null;
  last_active_at: string | null;
  tools_used: string[];
  total_spend_cents: number;
}

export async function listUsers(
  opts: {
    cursor?: string;
    search?: string;
    signup_from?: string;
    signup_to?: string;
  } = {}
): Promise<{ items: UserRow[]; next_cursor: string | null }> {
  const res = await fetch(`${API_BASE}/api/admin/users?${qs(opts)}`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`listUsers: ${res.status}`);
  const raw = (await res.json()) as {
    items: RawUserOut[];
    next_cursor: string | null;
  };
  const items: UserRow[] = raw.items.map((u) => ({
    id: u.user_id,
    email: u.email ?? "",
    display_name: u.display_name,
    role: u.role,
    signup_at: u.created_at ?? "",
    last_active_at: u.last_active_at,
    tools_used: u.tools_used ?? [],
    total_spend_cents: u.total_spend_cents ?? 0
  }));
  return { items, next_cursor: raw.next_cursor };
}

export interface UserRunRow {
  id: string;
  status: string;
  cost_cents: number;
  finished_at: string | null;
}

export interface UserPaymentRow {
  id: string;
  amount_cents: number;
  status: string;
  created_at: string;
}

export interface UserTimeline {
  profile: UserRow;
  runs: UserRunRow[];
  lessons: ToolEventRow[];
  payments: UserPaymentRow[];
  events: ToolEventRow[];
}

export async function getUserTimeline(id: string): Promise<UserTimeline> {
  const res = await fetch(
    `${API_BASE}/api/admin/users/${encodeURIComponent(id)}/timeline`,
    {
      headers: await authHeaders(),
      cache: "no-store"
    }
  );
  if (!res.ok) throw new Error(`getUserTimeline: ${res.status}`);
  return res.json() as Promise<UserTimeline>;
}

// ---------------------------------------------------------------------------
// Phase 33-17 — reports / revenue / system / audit / alerts
//
// All wrappers attach the user's Supabase access token via authHeaders() and
// hit FastAPI directly. Refund POSTs go through Next.js proxy
// routes (web-next/app/api/admin/*) so the same writeAdminAudit Server-Action
// audit pattern applies even when FastAPI's belt-and-suspenders insert also
// fires.
// ---------------------------------------------------------------------------

export interface ReportRow {
  id: string;
  user_id: string | null;
  user_email: string | null;
  home_dispensary_id: string | null;
  status: string;
  tier: string | null;
  created_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  competitors_read: number;
  competitors_total: number;
  cost_cents: number;
}

export interface ReportListResponse {
  items: ReportRow[];
  next_cursor: string | null;
  has_more: boolean;
}

export async function listReports(
  opts: { cursor?: string; status?: string; search?: string } = {}
): Promise<ReportListResponse> {
  const res = await fetch(`${API_BASE}/api/admin/reports?${qs(opts)}`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`listReports: ${res.status}`);
  return res.json() as Promise<ReportListResponse>;
}

export interface ReportDetail extends ReportRow {
  queue_wait_ms: number | null;
  work_ms: number | null;
  total_ms: number | null;
  // Phase 35 (33-17 cleanup): real per-stage durations written by the
  // pipeline executor. NULL on runs that predate the migration; the
  // page renders "—" for those and keeps showing queue/work/total.
  read_ms: number | null;
  score_ms: number | null;
  render_ms: number | null;
  payment_status: string | null;
}

export async function getReport(id: string): Promise<ReportDetail> {
  const res = await fetch(
    `${API_BASE}/api/admin/reports/${encodeURIComponent(id)}`,
    { headers: await authHeaders(), cache: "no-store" }
  );
  if (!res.ok) throw new Error(`getReport: ${res.status}`);
  return res.json() as Promise<ReportDetail>;
}

export interface RevenueDailyRow {
  day: string | null;
  cents: number;
  count: number;
}

export interface RevenueDriftState {
  condition_key: string;
  currently_firing: boolean;
  last_fired_at: string | null;
  last_checked_at: string | null;
  last_payload: Record<string, unknown> | null;
}

export interface RevenuePaymentRow {
  id: string;
  user_id: string | null;
  run_id: string | null;
  status: string;
  amount_cents: number;
  currency: string | null;
  external_charge_id: string | null;
  external_session_id: string | null;
  external_payment_id: string | null;
  refund_reason: string | null;
  created_at: string | null;
}

export interface RevenueOverview {
  daily: RevenueDailyRow[];
  drift_state: RevenueDriftState | null;
  recent: RevenuePaymentRow[];
}

export async function getRevenue(): Promise<RevenueOverview> {
  const res = await fetch(`${API_BASE}/api/admin/revenue`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`getRevenue: ${res.status}`);
  return res.json() as Promise<RevenueOverview>;
}

export interface RefundResult {
  refund_id: string | null;
  status: string | null;
  amount_cents: number | null;
  local_payment_updated: boolean;
}

export async function refundPayment(body: {
  charge_id: string;
  amount_cents?: number;
  reason: string;
}): Promise<RefundResult> {
  const res = await fetch(`${API_BASE}/api/admin/revenue/refund`, {
    method: "POST",
    headers: { ...(await authHeaders()), "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    throw new Error(`refundPayment: ${res.status} ${await res.text()}`);
  }
  return res.json() as Promise<RefundResult>;
}

export interface MetricRow {
  metric: string;
  hour_bucket: string | null;
  value: number | null;
}

export interface SystemErrorRow {
  id: string;
  occurred_at: string | null;
  level: string;
  surface: string;
  route: string | null;
  message: string;
  build_sha: string | null;
  request_id: string | null;
}

export interface SystemOverview {
  latency: MetricRow[];
  recent_errors: SystemErrorRow[];
  db_size_bytes: number;
}

export async function getSystem(): Promise<SystemOverview> {
  const res = await fetch(`${API_BASE}/api/admin/system`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`getSystem: ${res.status}`);
  return res.json() as Promise<SystemOverview>;
}

// Phase 35 #42 — /admin/platform external-service health rollup.
export interface PlatformOverview {
  db: {
    ping_ms: number;
  };
  payment_webhook: {
    latest: string | null;
    count_24h: number;
  };
  task_queue: {
    by_status: Record<string, number>;
    stuck_doing: number;
  };
}

export async function getPlatform(): Promise<PlatformOverview> {
  const res = await fetch(`${API_BASE}/api/admin/platform`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`getPlatform: ${res.status}`);
  return res.json() as Promise<PlatformOverview>;
}

export interface AuditRow {
  id: string;
  occurred_at: string;
  actor_user_id: string | null;
  route: string;
  verb: string;
  target_id: string | null;
  response_status: number | null;
  duration_ms: number | null;
}

export interface AuditListResponse {
  items: AuditRow[];
  next_cursor: string | null;
  has_more: boolean;
}

/** List admin_audit_log rows. Wraps the existing 33-09 GET /api/admin/audit. */
export async function listAuditLog(
  opts: { cursor?: string; search?: string; actor_user_id?: string } = {}
): Promise<AuditListResponse> {
  const res = await fetch(`${API_BASE}/api/admin/audit?${qs(opts)}`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`listAuditLog: ${res.status}`);
  return res.json() as Promise<AuditListResponse>;
}

/** Single audit row with full snapshots (for JsonDiffDrawer). The 33-09
 *  list endpoint does not return before/after; this dedicated detail call
 *  reads the row by id from the same table. Falls back to listAuditLog with
 *  a hand-built filter until a /api/admin/audit/{id} endpoint exists. */
export interface AuditRowDetail extends AuditRow {
  request_body: unknown;
  before_snapshot: unknown;
  after_snapshot: unknown;
}

export interface AlertRow {
  condition_key: string;
  currently_firing: boolean;
  last_fired_at: string | null;
  last_checked_at: string | null;
  last_payload: Record<string, unknown> | null;
}

export async function listAlerts(): Promise<{ items: AlertRow[] }> {
  const res = await fetch(`${API_BASE}/api/admin/alerts`, {
    headers: await authHeaders(),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`listAlerts: ${res.status}`);
  return res.json() as Promise<{ items: AlertRow[] }>;
}

export interface AlertHistoryRow {
  id: string;
  occurred_at: string | null;
  route: string;
  request_body: unknown;
  after_snapshot: unknown;
  response_status: number | null;
}

export async function getAlertHistory(
  key: string
): Promise<{ items: AlertHistoryRow[] }> {
  const res = await fetch(
    `${API_BASE}/api/admin/alerts/${encodeURIComponent(key)}/history`,
    { headers: await authHeaders(), cache: "no-store" }
  );
  if (!res.ok) throw new Error(`getAlertHistory: ${res.status}`);
  return res.json() as Promise<{ items: AlertHistoryRow[] }>;
}
