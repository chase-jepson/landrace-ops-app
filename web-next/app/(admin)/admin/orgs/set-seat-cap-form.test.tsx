import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/admin/set-seat-cap-action", () => ({
  setSeatCapAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: vi.fn().mockImplementation(() => [undefined, vi.fn(), false]),
  };
});

const { SetSeatCapForm } = await import("./set-seat-cap-form");

describe("SetSeatCapForm", () => {
  it("renders with the current cap value pre-filled", () => {
    render(<SetSeatCapForm orgId="org-1" currentCap={20} />);
    const input = screen.getByRole("spinbutton", { name: /seat cap/i }) as HTMLInputElement;
    expect(input).toBeDefined();
    expect(Number(input.defaultValue)).toBe(20);
  });

  it("has a hidden org_id input with the correct value", () => {
    render(<SetSeatCapForm orgId="org-abc" currentCap={10} />);
    const hidden = document.querySelector(
      'input[name="org_id"]'
    ) as HTMLInputElement | null;
    expect(hidden?.value).toBe("org-abc");
  });

  it("wires useActionState with setSeatCapAction", async () => {
    const { setSeatCapAction } = await import("@/lib/admin/set-seat-cap-action");
    const { useActionState } = await import("react");
    render(<SetSeatCapForm orgId="org-1" currentCap={5} />);
    expect(vi.mocked(useActionState)).toHaveBeenCalledWith(setSeatCapAction, undefined);
  });
});
