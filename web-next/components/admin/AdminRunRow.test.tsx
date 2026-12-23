import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// Mock the lib/admin/api module so AdminRunRow's imports land on vi.fn()s.
vi.mock("@/lib/admin/api", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/admin/api")
  >("@/lib/admin/api");
  return {
    ...actual,
    requeueRun: vi.fn(),
    refundRun: vi.fn(),
  };
});

import {
  requeueRun,
  refundRun,
  type AdminRun,
} from "@/lib/admin/api";
import { AdminRunRow } from "./AdminRunRow";

const requeueMock = vi.mocked(requeueRun);
const refundMock = vi.mocked(refundRun);

function makeRow(overrides: Partial<AdminRun> = {}): AdminRun {
  return {
    run_id: "00000000-0000-4000-8000-000000000001",
    status: "failed",
    tier: "paid",
    created_at: "2026-04-23T12:00:00Z",
    started_at: "2026-04-23T12:00:05Z",
    completed_at: "2026-04-23T12:03:00Z",
    competitors_read: 18,
    competitors_total: 20,
    owner_email: "op@example.com",
    home_store_name: "Example Store",
    home_store_city: "Springfield",
    cost_cents: 1000,
    ...overrides,
  };
}

function renderRow(row: AdminRun = makeRow()): {
  onRowChange: ReturnType<typeof vi.fn>;
  onMessage: ReturnType<typeof vi.fn>;
} {
  const onRowChange = vi.fn();
  const onMessage = vi.fn();
  render(
    <table>
      <tbody>
        <AdminRunRow
          row={row}
          onRowChange={onRowChange}
          onMessage={onMessage}
        />
      </tbody>
    </table>,
  );
  return { onRowChange, onMessage };
}

describe("AdminRunRow", () => {
  beforeEach(() => {
    requeueMock.mockReset();
    refundMock.mockReset();
  });

  it("renders run id (truncated to 8 chars) + owner email + home store + cost + 2 actions for paid runs", () => {
    renderRow();
    expect(screen.getByText("00000000")).toBeInTheDocument();
    expect(screen.getByText("op@example.com")).toBeInTheDocument();
    expect(screen.getByText(/Example Store/)).toBeInTheDocument();
    expect(screen.getByText("$10")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Re-queue$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Refund$/ })).toBeInTheDocument();
  });

  it("does NOT render a Refund button for free-tier runs (cost_cents = 0)", () => {
    renderRow(makeRow({ tier: "free", cost_cents: 0 }));
    expect(screen.queryByRole("button", { name: /^Refund$/ })).toBeNull();
  });

  it("does NOT render a Refund button for already-refunded runs", () => {
    renderRow(makeRow({ status: "refunded" }));
    expect(screen.queryByRole("button", { name: /^Refund$/ })).toBeNull();
  });

  it("clicking Re-queue once swaps the button label to 'Confirm re-queue?' without calling the API", async () => {
    renderRow();
    fireEvent.click(screen.getByRole("button", { name: /^Re-queue$/ }));
    expect(
      await screen.findByRole("button", { name: /Confirm re-queue\?/ }),
    ).toBeInTheDocument();
    expect(requeueMock).not.toHaveBeenCalled();
  });

  it("clicking Confirm re-queue calls requeueRun and flips the row status to pending", async () => {
    requeueMock.mockResolvedValueOnce({
      requeued: true,
      run_id: "00000000-0000-4000-8000-000000000001",
    });
    const { onRowChange } = renderRow();

    fireEvent.click(screen.getByRole("button", { name: /^Re-queue$/ }));
    const confirmBtn = await screen.findByRole("button", {
      name: /Confirm re-queue\?/,
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(requeueMock).toHaveBeenCalledTimes(1));
    expect(requeueMock).toHaveBeenCalledWith(
      "00000000-0000-4000-8000-000000000001",
    );
    await waitFor(() =>
      expect(onRowChange).toHaveBeenCalledWith({ status: "pending" }),
    );
  });

  it("Refund opens a modal; Cancel closes without calling the API", async () => {
    renderRow();
    fireEvent.click(screen.getByRole("button", { name: /^Refund$/ }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Cancel$/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(refundMock).not.toHaveBeenCalled();
  });

  it("Refund modal confirm calls refundRun and shows a webhook-pending message", async () => {
    refundMock.mockResolvedValueOnce({
      refund_triggered: true,
      run_id: "00000000-0000-4000-8000-000000000001",
    });
    const { onMessage } = renderRow();

    fireEvent.click(screen.getByRole("button", { name: /^Refund$/ }));
    const dialog = await screen.findByRole("dialog");
    const confirmBtn = dialog.querySelector(
      '[data-testid$="-confirm"]',
    ) as HTMLButtonElement;
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(refundMock).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(onMessage).toHaveBeenCalledWith(
        expect.stringContaining("Refund triggered"),
      ),
    );
  });

  it("Refund rejection surfaces the error message via onMessage", async () => {
    refundMock.mockRejectedValueOnce(new Error("stripe down"));
    const { onMessage } = renderRow();

    fireEvent.click(screen.getByRole("button", { name: /^Refund$/ }));
    const dialog = await screen.findByRole("dialog");
    const confirmBtn = dialog.querySelector(
      '[data-testid$="-confirm"]',
    ) as HTMLButtonElement;
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(refundMock).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(onMessage).toHaveBeenCalledWith("stripe down"),
    );
  });
});
