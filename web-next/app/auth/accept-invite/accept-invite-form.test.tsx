import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

// Mock acceptInviteAction
vi.mock("@/lib/operations-academy/org/actions/accept-invite", () => ({
  acceptInviteAction: vi.fn().mockResolvedValue({ ok: true })
}));

// Mock next/navigation router (component calls router.push after success)
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() })
}));

// Mock the Supabase browser client. The component calls
// createBrowserClient(...) twice: once on mount to read the session, and
// once on submit to call updateUser. We expose configurable mocks so each
// test can pick the session shape it needs.
const getSessionMock = vi.fn();
const updateUserMock = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createBrowserClient: vi.fn(() => ({
    auth: {
      getSession: getSessionMock,
      updateUser: updateUserMock
    }
  }))
}));

const { AcceptInviteForm } = await import("./accept-invite-form");

describe("AcceptInviteForm (client-side phased flow)", () => {
  beforeEach(() => {
    getSessionMock.mockReset();
    updateUserMock.mockReset();
    // Set required env vars the component reads (NEXT_PUBLIC_*).
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  });

  it("shows the 'checking' state on initial mount", () => {
    // Never-resolving session lookup so the component stays in checking.
    getSessionMock.mockImplementation(() => new Promise(() => {}));
    render(<AcceptInviteForm inviteId="invite-abc" orgName="Acme Dispensary" />);
    expect(screen.getByText(/checking your invite/i)).toBeDefined();
  });

  it("renders the password form when the URL fragment yields a session", async () => {
    getSessionMock.mockResolvedValue({
      data: { session: { user: { id: "u-1", email: "user@example.com" } } }
    });

    render(<AcceptInviteForm inviteId="invite-abc" orgName="Acme Dispensary" />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /accept invitation/i })
      ).toBeDefined();
    });
    expect(screen.getByText(/set a password to finish joining/i)).toBeDefined();
    expect(screen.getByText(/Acme Dispensary/i)).toBeDefined();
  });

  it("falls into the error phase when no session is present (stale or wrong link)", async () => {
    getSessionMock.mockResolvedValue({ data: { session: null } });

    render(<AcceptInviteForm inviteId="invite-abc" orgName="Acme Dispensary" />);

    await waitFor(() => {
      expect(
        screen.getByText(/this invite link is invalid or has already been used/i)
      ).toBeDefined();
    });
  });
});
