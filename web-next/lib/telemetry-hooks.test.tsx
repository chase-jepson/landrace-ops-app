// Phase 33-10 Task 1: client-side telemetry hooks coverage. Mocks fetch +
// next/navigation so the hook can be exercised without a Next runtime.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, act } from "@testing-library/react";
import type { ReactElement } from "react";

const fetchMock = vi.fn<(input: unknown, init?: { body?: BodyInit }) => Promise<Response>>(
  async () => new Response("{}", { status: 200 }),
);
vi.stubGlobal("fetch", fetchMock);

let currentPath = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => currentPath,
}));

import { TelemetryProvider } from "@/components/providers/TelemetryProvider";

describe("TelemetryProvider + usePageView", () => {
  beforeEach(() => {
    fetchMock.mockClear();
    currentPath = "/";
  });

  function Harness({ children }: { children?: ReactElement }) {
    return <TelemetryProvider>{children ?? <div data-testid="ok" />}</TelemetryProvider>;
  }

  function callBody(idx: number): Record<string, unknown> {
    const call = fetchMock.mock.calls[idx];
    const init = call?.[1] as { body?: BodyInit } | undefined;
    return JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
  }

  it("fires exactly one /api/events POST per pathname change", async () => {
    const { rerender } = render(<Harness />);
    // Allow effect to flush.
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const firstUrl = fetchMock.mock.calls[0]?.[0];
    expect(firstUrl).toBe("/api/events");
    const body = callBody(0);
    expect(body.kind).toBe("page_view");
    expect(body.surface).toBe("web-next");
    expect(body.route).toBe("/");

    // Same pathname => no extra emit.
    rerender(<Harness />);
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // New pathname => one more emit.
    currentPath = "/curated-catalog";
    rerender(<Harness />);
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const second = callBody(1);
    expect(second.route).toBe("/curated-catalog");
  });

  it("does not crash when fetch rejects (telemetry failure must not bubble)", async () => {
    fetchMock.mockImplementationOnce(async () => {
      throw new Error("network down");
    });
    expect(() => render(<Harness />)).not.toThrow();
    await act(async () => {});
  });
});
