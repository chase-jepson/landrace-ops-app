import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CreateOrgDialog } from "./create-org-dialog";

vi.mock("@/lib/operations-academy/org/actions/create-org", () => ({
  createOrgAction: vi.fn().mockResolvedValue({ ok: true })
}));

describe("CreateOrgDialog", () => {
  it("renders fields and 'Add another store' button adds rows", () => {
    render(<CreateOrgDialog open={true} onClose={() => {}} />);
    expect(screen.getByLabelText(/organization name/i)).toBeDefined();
    const inputsBefore = screen.getAllByPlaceholderText(/store \d/i);
    expect(inputsBefore.length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: /add another store/i }));
    const inputsAfter = screen.getAllByPlaceholderText(/store \d/i);
    expect(inputsAfter.length).toBe(2);
  });

  it("does not render when open=false", () => {
    render(<CreateOrgDialog open={false} onClose={() => {}} />);
    expect(screen.queryByLabelText(/organization name/i)).toBeNull();
  });
});
