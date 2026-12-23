import type { Metadata } from "next";
import type { ReactElement } from "react";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase-server";
import { AdminRunsClient } from "./AdminRunsClient";
import type { ListAdminRunsResponse } from "@/lib/admin/api";

export const metadata: Metadata = {
  title: "Runs",
};

import { getApiBaseUrl } from "@/lib/env";
import { requireAdmin } from "@/lib/admin/auth";
const API_BASE = getApiBaseUrl();

interface ServerFetchResult {
  status: number;
  body: ListAdminRunsResponse | null;
}

async function fetchRunsServerSide(
  accessToken: string,
  page: number,
): Promise<ServerFetchResult> {
  try {
    const r = await fetch(
      `${API_BASE}/api/admin/runs?page=${page}&page_size=25`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    if (!r.ok) return { status: r.status, body: null };
    const body = (await r.json()) as ListAdminRunsResponse;
    return { status: r.status, body };
  } catch {
    return { status: 500, body: null };
  }
}

interface PageProps {
  searchParams: Promise<{ page?: string }>;
}

/**
 * /admin/runs, internal admin dashboard for comparison runs (Plan 32-15).
 *
 * Auth gates (SSR, layered):
 *   1. (admin)/admin/layout.tsx `requireAdmin()` runs server-side before
 *      this page renders, throws notFound() (404) for non-admins.
 *   2. FastAPI `/api/admin/runs` also guards with `require_admin`, so even
 *      if an attacker bypassed the layer above, the API still returns 403.
 */
export default async function AdminRunsPage({
  searchParams,
}: PageProps): Promise<ReactElement> {
  await requireAdmin();
  const supabase = await createServerClient();

  // Forward Supabase access token as Bearer to FastAPI.
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    redirect("/signin");
  }

  const sp = await searchParams;
  const page = sp.page ? Math.max(1, parseInt(sp.page, 10) || 1) : 1;
  const result = await fetchRunsServerSide(accessToken, page);

  if (result.status === 401) redirect("/signin");
  if (result.status === 403) redirect("/");

  if (!result.body) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-10">
        <p
          className="text-sm leading-6 text-destructive"
          data-testid="admin-runs-error"
        >
          Couldn&apos;t load admin runs. Try again.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10">
      <header className="flex items-baseline justify-between">
        <h1 className="text-xl leading-7 font-semibold text-text-primary">
          Runs
        </h1>
        <span className="rounded-[var(--radius-pill)] border border-border bg-bg-elevated px-2 py-1 text-xs leading-5 text-text-secondary">
          {result.body.total} total
        </span>
      </header>
      <AdminRunsClient initialPage={result.body} />
    </div>
  );
}
