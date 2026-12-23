import { describe, it, expect, vi, beforeEach } from "vitest";
import { USER_A_ID } from "./fixtures";

// Mock next/navigation redirect, throws so the server action aborts like Next does in prod.
const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url)
}));

// Chainable Supabase mock: supabase.from('user_profiles').update({...}).eq('user_id', id)
const updateMock = vi.fn();
const eqMock = vi.fn();
const getUserMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: { getUser: () => getUserMock() },
    from: (_table: string) => ({
      update: (payload: Record<string, unknown>) => {
        updateMock(payload);
        return {
          eq: (col: string, value: string) => eqMock(col, value)
        };
      }
    })
  }))
}));

// Import AFTER vi.mock so hoisted mocks are active.
import { submitRoleAction } from "../../../app/operations-academy/onboarding/actions";

function fd(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

describe("submitRoleAction, Plan 30-04 onboarding server action", () => {
  beforeEach(() => {
    redirectMock.mockClear();
    updateMock.mockReset();
    eqMock.mockReset();
    getUserMock.mockReset();
    // Default: authed user + successful update.
    getUserMock.mockResolvedValue({ data: { user: { id: USER_A_ID } } });
    eqMock.mockResolvedValue({ error: null });
  });

  it("missing display_name → fieldErrors.display_name set, no supabase call", async () => {
    const result = await submitRoleAction(
      undefined,
      fd({ display_name: "", role_slug: "budtender" })
    );
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.display_name).toBeTruthy();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("missing role_slug → fieldErrors.role_slug set", async () => {
    const result = await submitRoleAction(
      undefined,
      fd({ display_name: "Chase", role_slug: "" })
    );
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.role_slug).toBeTruthy();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("display_name longer than 80 chars → fieldErrors.display_name set", async () => {
    const tooLong = "x".repeat(81);
    const result = await submitRoleAction(
      undefined,
      fd({ display_name: tooLong, role_slug: "budtender" })
    );
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.display_name).toBeTruthy();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("invalid role_slug (e.g. 'budtendor') → fieldErrors.role_slug = 'Unknown role.'", async () => {
    const result = await submitRoleAction(
      undefined,
      fd({ display_name: "Chase", role_slug: "budtendor" })
    );
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.role_slug).toBe("Unknown role.");
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("unauthed user → error 'Session expired, please sign in again.'", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const result = await submitRoleAction(
      undefined,
      fd({ display_name: "Chase", role_slug: "budtender" })
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Session expired, please sign in again.");
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("valid submission with real role → UPDATE payload and redirect to /operations-academy", async () => {
    await expect(
      submitRoleAction(
        undefined,
        fd({ display_name: "Chase Jepson", role_slug: "compliance-manager" })
      )
    ).rejects.toThrow("NEXT_REDIRECT:/operations-academy");

    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledWith({
      display_name: "Chase Jepson",
      role_slug: "compliance-manager",
      not_in_industry: false
    });
    expect(eqMock).toHaveBeenCalledWith("user_id", USER_A_ID);
    expect(redirectMock).toHaveBeenCalledWith("/operations-academy");
  });

  it("'not-in-industry' → UPDATE has role_slug: null + not_in_industry: true", async () => {
    await expect(
      submitRoleAction(
        undefined,
        fd({ display_name: "Curious Learner", role_slug: "not-in-industry" })
      )
    ).rejects.toThrow("NEXT_REDIRECT:/operations-academy");

    expect(updateMock).toHaveBeenCalledWith({
      display_name: "Curious Learner",
      role_slug: null,
      not_in_industry: true
    });
  });

  it("supabase UPDATE error → error 'Could not save your role, try again.' (no redirect)", async () => {
    eqMock.mockResolvedValue({ error: { message: "permission denied" } });
    const result = await submitRoleAction(
      undefined,
      fd({ display_name: "Chase", role_slug: "budtender" })
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Could not save your role, try again.");
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("trims leading/trailing whitespace on display_name before saving", async () => {
    await expect(
      submitRoleAction(
        undefined,
        fd({ display_name: "   Chase   ", role_slug: "store-manager-gm" })
      )
    ).rejects.toThrow("NEXT_REDIRECT:/operations-academy");

    expect(updateMock).toHaveBeenCalledWith({
      display_name: "Chase",
      role_slug: "store-manager-gm",
      not_in_industry: false
    });
  });
});
