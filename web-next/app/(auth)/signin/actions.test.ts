import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock next/navigation redirect, throws so we can catch in tests (Next.js convention)
const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url)
}));

// Mock supabase-server createServerClient
const signInWithPasswordMock = vi.fn();
vi.mock("../../../lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: { signInWithPassword: (...args: unknown[]) => signInWithPasswordMock(...args) }
  }))
}));

// actions.ts reads request headers. Stub them so the unit
// tests stay focused on the auth-handling branches.
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({ get: () => null }))
}));

import { signInAction } from "./actions";

function makeFormData(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

describe("signInAction", () => {
  beforeEach(() => {
    redirectMock.mockClear();
    signInWithPasswordMock.mockReset();
  });

  it("returns field error when email missing/invalid", async () => {
    const result = await signInAction(undefined, makeFormData({ email: "not-an-email", password: "longenough" }));
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.email).toBeTruthy();
    expect(signInWithPasswordMock).not.toHaveBeenCalled();
  });

  it("returns field error when password too short", async () => {
    const result = await signInAction(undefined, makeFormData({ email: "a@b.com", password: "short" }));
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.password).toBeTruthy();
  });

  it("returns both field errors on empty form", async () => {
    const result = await signInAction(undefined, makeFormData({ email: "", password: "" }));
    expect(result.fieldErrors?.email).toBeTruthy();
    expect(result.fieldErrors?.password).toBeTruthy();
  });

  it("returns generic error when Supabase rejects credentials", async () => {
    signInWithPasswordMock.mockResolvedValue({ error: { message: "Invalid login credentials" } });
    const result = await signInAction(undefined, makeFormData({ email: "a@b.com", password: "longenough" }));
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Email or password is incorrect");
    expect(result.fieldErrors).toBeUndefined();
  });

  it("calls redirect('/') on Supabase success", async () => {
    signInWithPasswordMock.mockResolvedValue({ error: null });
    await expect(
      signInAction(undefined, makeFormData({ email: "a@b.com", password: "longenough" }))
    ).rejects.toThrow("NEXT_REDIRECT:/");
    expect(redirectMock).toHaveBeenCalledWith("/");
  });
});
