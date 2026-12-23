import { describe, it, expect, vi, beforeEach } from "vitest";

const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url)
}));

const headersGetMock = vi.fn((_k: string) => "https://example.com");
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({ get: (k: string) => headersGetMock(k) }))
}));

const signUpMock = vi.fn();
vi.mock("../../../lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: { signUp: (...args: unknown[]) => signUpMock(...args) }
  }))
}));

// signUpAction consults isFeatureEnabled('disable_new_signups')
// before doing DB work. Default to false so the rest of the suite exercises
// the success / failure branches.
vi.mock("../../../lib/feature-flags", () => ({
  isFeatureEnabled: vi.fn(async () => false)
}));


vi.mock("../../../lib/telemetry-server", () => ({
  emitEventServer: vi.fn(async () => undefined)
}));

import { signUpAction } from "./actions";

function makeFormData(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

describe("signUpAction", () => {
  beforeEach(() => {
    redirectMock.mockClear();
    signUpMock.mockReset();
    headersGetMock.mockReset();
    headersGetMock.mockReturnValue("https://example.com");
  });

  it("returns field error when email invalid", async () => {
    const result = await signUpAction(undefined, makeFormData({ email: "not-an-email", password: "longenough" }));
    expect(result.fieldErrors?.email).toBeTruthy();
    expect(signUpMock).not.toHaveBeenCalled();
  });

  it("returns field error when password too short", async () => {
    const result = await signUpAction(undefined, makeFormData({ email: "a@b.com", password: "short" }));
    expect(result.fieldErrors?.password).toBeTruthy();
  });

  it("returns generic error when Supabase rejects signup", async () => {
    signUpMock.mockResolvedValue({ error: { message: "User already registered" } });
    const result = await signUpAction(undefined, makeFormData({ email: "a@b.com", password: "longenough" }));
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Could not create account. Try a different email.");
  });

  it("redirects to /verify on Supabase success", async () => {
    signUpMock.mockResolvedValue({ error: null });
    await expect(
      signUpAction(undefined, makeFormData({ email: "a@b.com", password: "longenough" }))
    ).rejects.toThrow("NEXT_REDIRECT:/verify");
    expect(redirectMock).toHaveBeenCalledWith("/verify");
  });

  it("passes emailRedirectTo built from request origin header", async () => {
    headersGetMock.mockReturnValue("https://staging.example.com");
    signUpMock.mockResolvedValue({ error: null });
    try {
      await signUpAction(undefined, makeFormData({ email: "a@b.com", password: "longenough" }));
    } catch {
      // redirect throws, expected
    }
    const callArg = signUpMock.mock.calls[0][0];
    expect(callArg.options.emailRedirectTo).toBe("https://staging.example.com/auth/callback");
  });
});
