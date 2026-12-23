import { describe, it, expect, vi, beforeEach } from "vitest";

const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url)
}));

const cookieSetMock = vi.fn();
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: cookieSetMock }))
}));

const requireUserMock = vi.fn();
vi.mock("../../lib/auth/require-user", () => ({
  requireUser: () => requireUserMock()
}));

const upsertMock = vi.fn();
const signOutMock = vi.fn();
const getUserMock = vi.fn(async () => ({ data: { user: null } }));
// Default: select.eq.maybeSingle returns the user's existing role so the
// upsert can pass it through unchanged. Tests that need a specific role
// override `roleSelectMock` directly.
const roleSelectMock = vi.fn(async () => ({ data: { role: null } }));
const fromMock = vi.fn(() => ({
  upsert: upsertMock,
  select: () => ({ eq: () => ({ maybeSingle: roleSelectMock }) }),
}));
vi.mock("../../lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    from: fromMock,
    auth: { signOut: signOutMock, getUser: getUserMock }
  }))
}));

// 33-10b: signOutAction now emits a logout event after signOut. The helper
// is fire-and-forget and swallows errors, but we still mock it so tests
// don't accidentally write to a Supabase client.
vi.mock("../../lib/telemetry-server", () => ({
  emitEventServer: vi.fn(async () => undefined)
}));

import { updateProfileAction, signOutAction } from "./actions";

function makeFormData(entries: Record<string, string>): FormData {
  // Plan 29-13: catalog_default_view + market_scan_default_view are now
  // required by the profile schema (with "table" defaults). Add them to
  // every test FormData unless the caller explicitly overrides.
  const merged: Record<string, string> = {
    catalog_default_view: "table",
    market_scan_default_view: "table",
    ...entries
  };
  const fd = new FormData();
  for (const [k, v] of Object.entries(merged)) fd.set(k, v);
  return fd;
}

const STUB_USER = { id: "00000000-0000-0000-0000-000000000001", email: "c@x.com" };

describe("updateProfileAction", () => {
  beforeEach(() => {
    redirectMock.mockClear();
    cookieSetMock.mockReset();
    requireUserMock.mockReset();
    upsertMock.mockReset();
    signOutMock.mockReset();
    requireUserMock.mockResolvedValue(STUB_USER);
  });

  it("returns fieldError when display_name is empty", async () => {
    const result = await updateProfileAction(undefined, makeFormData({
      display_name: "   ",
      theme: "mint-dark",
      home_dispensary_id: ""
    }));
    expect(result.fieldErrors?.display_name).toBe("Enter a display name");
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("returns fieldError when theme not in THEMES", async () => {
    const result = await updateProfileAction(undefined, makeFormData({
      display_name: "Chase",
      theme: "hot-pink",
      home_dispensary_id: ""
    }));
    expect(result.fieldErrors?.theme).toBeTruthy();
  });

  it("accepts empty home_dispensary_id as null (no error)", async () => {
    upsertMock.mockResolvedValue({ error: null });
    const result = await updateProfileAction(undefined, makeFormData({
      display_name: "Chase",
      theme: "mint-dark",
      home_dispensary_id: ""
    }));
    expect(result.ok).toBe(true);
    const upsertArg = upsertMock.mock.calls[0][0];
    expect(upsertArg.home_dispensary_id).toBeNull();
  });

  it("rejects non-uuid home_dispensary_id", async () => {
    const result = await updateProfileAction(undefined, makeFormData({
      display_name: "Chase",
      theme: "mint-dark",
      home_dispensary_id: "not-a-uuid"
    }));
    expect(result.fieldErrors?.home_dispensary_id).toBeTruthy();
  });

  it("returns error with supabase detail on upsert failure", async () => {
    upsertMock.mockResolvedValue({ error: { message: "conflict" } });
    const result = await updateProfileAction(undefined, makeFormData({
      display_name: "Chase",
      theme: "mint-dark",
      home_dispensary_id: ""
    }));
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Could not save profile");
    expect(result.error).toContain("conflict");
  });

  it("happy path: upserts + sets canna_theme cookie with httpOnly:false + returns ok:true", async () => {
    upsertMock.mockResolvedValue({ error: null });
    const result = await updateProfileAction(undefined, makeFormData({
      display_name: "Chase",
      theme: "orange-dark",
      home_dispensary_id: ""
    }));
    expect(result.ok).toBe(true);
    expect(cookieSetMock).toHaveBeenCalledWith(
      "canna_theme",
      "orange-dark",
      expect.objectContaining({ httpOnly: false, sameSite: "lax", path: "/" })
    );
  });

  it("upserts with user.id from requireUser (ignores any formData user_id)", async () => {
    upsertMock.mockResolvedValue({ error: null });
    await updateProfileAction(undefined, makeFormData({
      display_name: "Chase",
      theme: "mint-dark",
      home_dispensary_id: ""
    }));
    const upsertArg = upsertMock.mock.calls[0][0];
    expect(upsertArg.user_id).toBe(STUB_USER.id);
  });
});

describe("signOutAction", () => {
  beforeEach(() => {
    redirectMock.mockClear();
    signOutMock.mockReset();
  });

  it("calls supabase.auth.signOut and redirects to /signin", async () => {
    signOutMock.mockResolvedValue({ error: null });
    await expect(signOutAction()).rejects.toThrow("NEXT_REDIRECT:/signin");
    expect(signOutMock).toHaveBeenCalled();
    expect(redirectMock).toHaveBeenCalledWith("/signin");
  });
});
