import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { OrgStore, ActionResult } from "@/lib/operations-academy/org/types";

vi.mock("@/lib/operations-academy/org/actions/create-store", () => ({
  createStoreAction: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@/lib/operations-academy/org/actions/delete-store", () => ({
  deleteStoreAction: vi.fn().mockResolvedValue({ ok: true }),
}));

const mockCreateFormAction = vi.fn();
const mockDeleteFormAction = vi.fn();

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: vi.fn().mockReturnValue([undefined, vi.fn(), false]),
  };
});

const { StoresSection } = await import("./stores-section");
const { useActionState } = await import("react");

const stores: OrgStore[] = [
  { id: "s-1", orgId: "org-1", name: "Main St", createdAt: "2025-01-01T00:00:00Z" },
  { id: "s-2", orgId: "org-1", name: "Downtown", createdAt: "2025-01-01T00:00:00Z" },
];

describe("StoresSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useActionState).mockReturnValue([undefined, vi.fn(), false]);
  });

  it("lists stores", () => {
    render(<StoresSection stores={stores} />);
    expect(screen.getByText("Main St")).toBeDefined();
    expect(screen.getByText("Downtown")).toBeDefined();
  });

  it("submits create form with store name input present", () => {
    vi.mocked(useActionState).mockReturnValue([undefined, mockCreateFormAction, false]);
    render(<StoresSection stores={stores} />);
    const nameInput = screen.getByPlaceholderText(/main st/i);
    expect(nameInput).toBeDefined();
    expect((nameInput as HTMLInputElement).name).toBe("name");
    // Add store button is present
    expect(screen.getByRole("button", { name: /add store/i })).toBeDefined();
  });

  it("shows error message when delete action returns an error", () => {
    const errorState: ActionResult = { ok: false, error: "Cannot delete this store — one or more active members are assigned only to this store. Reassign them first." };
    // The first useActionState call (for create) returns undefined; subsequent calls (for StoreRow) return error
    let callCount = 0;
    vi.mocked(useActionState).mockImplementation(() => {
      callCount += 1;
      // First call = createStoreAction state
      if (callCount === 1) return [undefined, mockCreateFormAction, false];
      // Subsequent = deleteStoreAction states
      return [errorState, mockDeleteFormAction, false];
    });
    render(<StoresSection stores={[stores[0]]} />);
    expect(screen.getByRole("alert")).toBeDefined();
    expect(screen.getByText(/cannot delete this store/i)).toBeDefined();
  });
});
