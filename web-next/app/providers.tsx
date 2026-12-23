"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactElement, type ReactNode } from "react";

/**
 * Client-side providers mounted once at the root of the App Router tree.
 * Currently wraps @tanstack/react-query's QueryClientProvider so the
 * /market-scan/processing/[id] page (Plan 32-14) can poll the compare run
 * status via useQuery without instantiating its own client.
 *
 * The QueryClient is created lazily in component state so every browser
 * session gets a single long-lived client (not a new one on every render,
 * and not a shared module-level singleton that would bleed state across
 * SSR requests).
 */
export function Providers({ children }: { children: ReactNode }): ReactElement {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // The poll loop in ProcessingClient manages its own retry
            // behavior; keep defaults conservative so random GETs elsewhere
            // don't retry transient failures indefinitely.
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
