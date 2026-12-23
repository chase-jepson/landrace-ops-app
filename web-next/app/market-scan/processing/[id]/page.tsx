import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactElement } from "react";

import { ProcessingClient } from "./ProcessingClient";
import { requireFeature } from "@/lib/auth/require-feature";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ checkout?: string }>;
}

/**
 * /market-scan/processing/[id], the "you've queued (or paid for) a run
 * and we're working on it" screen. Plan 32-14.
 *
 * Server responsibilities:
 * - `?checkout=success` (Stripe return): redirect to /market-scan/report/[id]
 *   which Plan 32-13 owns. The report page re-fetches from the API and only
 *   renders paid content when the webhook (Plan 32-08) has flipped the row.
 * - `?checkout=cancelled` (Stripe cancel): render an inline banner with the
 *   exact UI-SPEC line 157 copy. No other server work.
 *
 * Everything else, polling, ETA, navigation on terminal status, lives in
 * ProcessingClient (requires browser APIs: react-query, document.hidden,
 * useRouter).
 */
export default async function ProcessingPage({
  params,
  searchParams,
}: PageProps): Promise<ReactElement> {
  await requireFeature("market_scan_enabled");
  const { id } = await params;
  const sp = await searchParams;

  if (sp.checkout === "success") {
    redirect(`/market-scan/report/${id}?checkout=success`);
  }

  const showCancelBanner = sp.checkout === "cancelled";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10">
      <h1 className="text-xl font-semibold leading-7 text-text-primary">
        We&apos;re generating your comparison
      </h1>
      {showCancelBanner ? (
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4 text-sm leading-6 text-text-primary"
        >
          Payment didn&apos;t complete. You haven&apos;t been charged.{" "}
          <a
            href={`/market-scan/report/${id}`}
            className="font-medium text-mint underline underline-offset-2 hover:text-mint-muted"
          >
            Try again
          </a>
        </div>
      ) : null}
      <ProcessingClient runId={id} />
      <p className="text-xs leading-5 text-text-muted">
        We&apos;ll email you when it&apos;s ready. You can also find this and your
        other reports on{" "}
        <Link
          href="/profile"
          className="font-medium text-mint underline-offset-2 hover:underline"
        >
          your profile page
        </Link>
        .
      </p>
    </div>
  );
}
