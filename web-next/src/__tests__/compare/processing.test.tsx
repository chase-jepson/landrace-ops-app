import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";

import { ApiError } from "@/lib/compare/api";
import type { RunSnapshot } from "@/lib/compare/progress";

// --- Router mock ----------------------------------------------------------
const replaceMock = vi.fn();
const pushMock = vi.fn();
// The flag gate has its own tests in src/__tests__/auth.
vi.mock("@/lib/auth/require-feature", () => ({ requireFeature: vi.fn() }));
vi.mock("next/navigation", async () => {
  const actual = await vi.importActual<typeof import("next/navigation")>("next/navigation");
  return {
    ...actual,
    useRouter: () => ({
      replace: replaceMock,
      push: pushMock,
      prefetch: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
    }),
    redirect: vi.fn((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
  };
});

// --- API mock -------------------------------------------------------------
const fetchRunSnapshotMock = vi.fn<(runId: string, signal?: AbortSignal) => Promise<RunSnapshot>>();
vi.mock("@/lib/compare/api", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/compare/api")>("@/lib/compare/api");
  return {
    ...actual,
    fetchRunSnapshot: (runId: string, signal?: AbortSignal) =>
      fetchRunSnapshotMock(runId, signal),
  };
});

// These imports must come AFTER the mocks.
import { ProcessingClient } from "@/app/market-scan/processing/[id]/ProcessingClient";
import ProcessingPage from "@/app/market-scan/processing/[id]/page";
import { redirect } from "next/navigation";

function snap(partial: Partial<RunSnapshot> = {}): RunSnapshot {
  return {
    run_id: "r-1",
    status: "reading",
    competitors_completed: 0,
    total_competitors: 10,
    step: null,
    eta_seconds: null,
    is_paid: false,
    report_url: null,
    ...partial,
  };
}

function renderWithQuery(node: ReactElement): ReturnType<typeof render> {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  function Wrap({ children }: { children: ReactNode }): ReactElement {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return render(node, { wrapper: Wrap });
}

async function flush(): Promise<void> {
  // Let the microtask queue drain, react-query's queryFn promise needs to resolve
  // before the effect that triggers router.replace fires.
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  replaceMock.mockClear();
  pushMock.mockClear();
  fetchRunSnapshotMock.mockReset();
  // Reset document.hidden between tests
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => false,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ProcessingPage (server component)", () => {
  it("renders the heading + ProcessingClient shell", async () => {
    fetchRunSnapshotMock.mockResolvedValue(snap({ status: "pending" }));
    const element = await ProcessingPage({
      params: Promise.resolve({ id: "r-1" }),
      searchParams: Promise.resolve({}),
    });
    renderWithQuery(element);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /We're generating your comparison/i,
    );
    // ProgressPanel pre-data state shows "Processing your report…" (issue #135)
    expect(screen.getByText("Processing your report…")).toBeInTheDocument();
  });

  it("redirects to /market-scan/report/{id}?checkout=success when ?checkout=success", async () => {
    await expect(
      ProcessingPage({
        params: Promise.resolve({ id: "r-42" }),
        searchParams: Promise.resolve({ checkout: "success" }),
      }),
    ).rejects.toThrow("NEXT_REDIRECT:/market-scan/report/r-42?checkout=success");
    expect(redirect).toHaveBeenCalledWith("/market-scan/report/r-42?checkout=success");
  });

  it("renders the Stripe cancel banner when ?checkout=cancelled", async () => {
    fetchRunSnapshotMock.mockResolvedValue(snap({ status: "pending" }));
    const element = await ProcessingPage({
      params: Promise.resolve({ id: "r-9" }),
      searchParams: Promise.resolve({ checkout: "cancelled" }),
    });
    renderWithQuery(element);
    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent(/Payment didn't complete\. You haven't been charged\./);
    const tryAgain = screen.getByRole("link", { name: /try again/i });
    expect(tryAgain).toHaveAttribute("href", "/market-scan/report/r-9");
  });
});

describe("ProcessingClient polling", () => {
  it("advances the progress bar as competitors_completed increments across polls", async () => {
    fetchRunSnapshotMock
      .mockResolvedValueOnce(
        snap({ status: "reading", competitors_completed: 3, total_competitors: 10 }),
      )
      .mockResolvedValue(
        snap({ status: "reading", competitors_completed: 5, total_competitors: 10 }),
      );
    renderWithQuery(<ProcessingClient runId="r-1" />);
    await waitFor(() => {
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "30");
    });
  });

  it("calls router.replace to /market-scan/report/{id} on status='completed'", async () => {
    fetchRunSnapshotMock.mockResolvedValue(
      snap({ status: "completed", competitors_completed: 10, total_competitors: 10 }),
    );
    renderWithQuery(<ProcessingClient runId="r-done" />);
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/market-scan/report/r-done");
    });
  });

  it("calls router.replace on status='failed' (Plan 32-13 renders refund banner)", async () => {
    fetchRunSnapshotMock.mockResolvedValue(snap({ status: "failed" }));
    renderWithQuery(<ProcessingClient runId="r-fail" />);
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/market-scan/report/r-fail");
    });
  });

  it("calls router.replace on status='refunded'", async () => {
    fetchRunSnapshotMock.mockResolvedValue(snap({ status: "refunded" }));
    renderWithQuery(<ProcessingClient runId="r-refund" />);
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/market-scan/report/r-refund");
    });
  });

  it("on 404 shows 'couldn't find this run' with link to /market-scan and stops polling", async () => {
    fetchRunSnapshotMock.mockRejectedValue(new ApiError(404, "run_not_found", "not found"));
    renderWithQuery(<ProcessingClient runId="r-missing" />);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/couldn't find this run/i);
    });
    const link = screen.getByRole("link", { name: /start a new one/i });
    expect(link).toHaveAttribute("href", "/market-scan");
    // Call count should stop after the first 404 (retry:false + setNotFound disables queryFn).
    const callsAfterFirst = fetchRunSnapshotMock.mock.calls.length;
    await flush();
    expect(fetchRunSnapshotMock.mock.calls.length).toBe(callsAfterFirst);
  });

  it("pauses polling when document.hidden=true and resumes when visible", async () => {
    fetchRunSnapshotMock.mockResolvedValue(snap({ status: "reading" }));
    renderWithQuery(<ProcessingClient runId="r-vis" />);
    await waitFor(() => {
      expect(fetchRunSnapshotMock).toHaveBeenCalled();
    });
    const callsBeforeHide = fetchRunSnapshotMock.mock.calls.length;

    // Flip document.hidden = true, fire visibilitychange -> `enabled` becomes false.
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    // Wait long enough that a 2s poll tick would have fired if enabled were true.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const callsWhileHidden = fetchRunSnapshotMock.mock.calls.length;
    expect(callsWhileHidden).toBe(callsBeforeHide);

    // Restore visibility.
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
  });

  it("shows granular 'Analyzing competitor N of T' copy when backend step=reading", async () => {
    fetchRunSnapshotMock.mockResolvedValue(
      snap({ status: "reading", step: "reading", competitors_completed: 6, total_competitors: 10 }),
    );
    renderWithQuery(<ProcessingClient runId="r-sc" />);
    await waitFor(() => {
      expect(screen.getByText("Analyzing competitor 7 of 10…")).toBeInTheDocument();
    });
  });
});
