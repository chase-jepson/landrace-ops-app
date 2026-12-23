import { describe, it, expect, vi, beforeEach } from "vitest";

// Phase 3.3 (test-coverage fix-pass): cover Phase 3.1 H-2 fix
// (8-digit OTP regex + per-IP rate limit + clientIp extraction).
//
// The action mirrors the signin action's structure for mocks.

const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url)
}));

const verifyOtpMock = vi.fn();
const updateUserMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: {
      verifyOtp: (...args: unknown[]) => verifyOtpMock(...args),
      updateUser: (...args: unknown[]) => updateUserMock(...args)
    }
  }))
}));

let headerMap: Record<string, string> = {};
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({
    get: (name: string) => headerMap[name.toLowerCase()] ?? null
  }))
}));

import { resetPasswordAction } from "./actions";
import { _resetAllForTesting, take } from "@/lib/auth/rate-limit";

function makeFormData(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

const VALID_PASSWORD = "longenough";

describe("resetPasswordAction OTP regex (Phase 3.1 H-2)", () => {
  beforeEach(() => {
    redirectMock.mockClear();
    verifyOtpMock.mockReset();
    updateUserMock.mockReset();
    headerMap = { "cf-connecting-ip": "10.0.0.1" };
    _resetAllForTesting();
  });

  it("rejects a 6-digit code with a fieldErrors.code", async () => {
    const result = await resetPasswordAction(
      undefined,
      makeFormData({
        email: "user@example.com",
        code: "123456",
        password: VALID_PASSWORD,
        password_confirm: VALID_PASSWORD
      })
    );
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.code).toBeTruthy();
    expect(verifyOtpMock).not.toHaveBeenCalled();
  });

  it("rejects a 7-digit code", async () => {
    const result = await resetPasswordAction(
      undefined,
      makeFormData({
        email: "user@example.com",
        code: "1234567",
        password: VALID_PASSWORD,
        password_confirm: VALID_PASSWORD
      })
    );
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.code).toBeTruthy();
  });

  it("accepts an 8-digit code and proceeds to verifyOtp", async () => {
    verifyOtpMock.mockResolvedValue({ error: null });
    updateUserMock.mockResolvedValue({ error: null });
    await expect(
      resetPasswordAction(
        undefined,
        makeFormData({
          email: "user@example.com",
          code: "12345678",
          password: VALID_PASSWORD,
          password_confirm: VALID_PASSWORD
        })
      )
    ).rejects.toThrow("NEXT_REDIRECT:/operations-academy");
    expect(verifyOtpMock).toHaveBeenCalledWith({
      email: "user@example.com",
      token: "12345678",
      type: "recovery"
    });
  });

  it("rejects a 9-digit code", async () => {
    const result = await resetPasswordAction(
      undefined,
      makeFormData({
        email: "user@example.com",
        code: "123456789",
        password: VALID_PASSWORD,
        password_confirm: VALID_PASSWORD
      })
    );
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.code).toBeTruthy();
  });

  it("returns generic invalid-or-expired on Supabase verifyOtp error", async () => {
    verifyOtpMock.mockResolvedValue({
      error: { message: "Token has expired" }
    });
    const result = await resetPasswordAction(
      undefined,
      makeFormData({
        email: "user@example.com",
        code: "12345678",
        password: VALID_PASSWORD,
        password_confirm: VALID_PASSWORD
      })
    );
    expect(result.ok).toBe(false);
    // Generic message — never leaks Supabase's "expired" vs "invalid" hint
    // (would be an enumeration channel).
    expect(result.error).toContain("invalid or expired");
    expect(result.error).not.toContain("Token has expired");
  });

  // Wave 11 (ECC test-coverage M-6): pin the no-enumeration-channel
  // guarantee against the alternate Supabase error wording. Same generic
  // outward message regardless of upstream error string.
  it("returns the same generic message when Supabase reports 'invalid' instead of 'expired'", async () => {
    verifyOtpMock.mockResolvedValue({
      error: { message: "Token is invalid" }
    });
    const result = await resetPasswordAction(
      undefined,
      makeFormData({
        email: "user@example.com",
        code: "12345678",
        password: VALID_PASSWORD,
        password_confirm: VALID_PASSWORD
      })
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("invalid or expired");
    expect(result.error).not.toContain("Token is invalid");
    // updateUser MUST NOT run when verifyOtp errored.
    expect(updateUserMock).not.toHaveBeenCalled();
  });

  // Wave 11 (ECC test-coverage M-6): exercise the full success path so
  // verifyOtp -> updateUser -> redirect is covered end-to-end and the
  // password is forwarded verbatim to Supabase.
  it("on success forwards the new password to updateUser and redirects to /operations-academy", async () => {
    verifyOtpMock.mockResolvedValue({ error: null });
    updateUserMock.mockResolvedValue({ error: null });

    await expect(
      resetPasswordAction(
        undefined,
        makeFormData({
          email: "user@example.com",
          code: "12345678",
          password: VALID_PASSWORD,
          password_confirm: VALID_PASSWORD
        })
      )
    ).rejects.toThrow("NEXT_REDIRECT:/operations-academy");

    expect(updateUserMock).toHaveBeenCalledTimes(1);
    expect(updateUserMock).toHaveBeenCalledWith({ password: VALID_PASSWORD });
  });

  // Wave 11 (ECC test-coverage M-6): when verifyOtp succeeds but
  // updateUser fails, the action returns ok:false with the supabase
  // password-update error message (not a redirect).
  it("surfaces the updateUser error when password update fails after a successful OTP verify", async () => {
    verifyOtpMock.mockResolvedValue({ error: null });
    updateUserMock.mockResolvedValue({
      error: { message: "Password is too short for this project policy" }
    });

    const result = await resetPasswordAction(
      undefined,
      makeFormData({
        email: "user@example.com",
        code: "12345678",
        password: VALID_PASSWORD,
        password_confirm: VALID_PASSWORD
      })
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe(
      "Password is too short for this project policy"
    );
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

describe("resetPasswordAction rate-limit (Phase 3.1 H-2)", () => {
  beforeEach(() => {
    redirectMock.mockClear();
    verifyOtpMock.mockReset();
    updateUserMock.mockReset();
    headerMap = { "cf-connecting-ip": "10.0.0.1" };
    _resetAllForTesting();
    verifyOtpMock.mockResolvedValue({
      error: { message: "Token is invalid" }
    });
  });

  it("returns 'too many attempts' on the 6th call from the same IP", async () => {
    const fd = () =>
      makeFormData({
        email: "user@example.com",
        code: "12345678",
        password: VALID_PASSWORD,
        password_confirm: VALID_PASSWORD
      });
    // First 5 calls hit Supabase (which we have mocked to error). 6th call
    // is rate-limited BEFORE Supabase.
    for (let i = 0; i < 5; i++) {
      const r = await resetPasswordAction(undefined, fd());
      expect(r.ok).toBe(false);
      expect(r.error).toContain("invalid or expired");
    }
    const sixth = await resetPasswordAction(undefined, fd());
    expect(sixth.ok).toBe(false);
    expect(sixth.error).toBe("Too many attempts. Try again in a few minutes.");
    expect(verifyOtpMock).toHaveBeenCalledTimes(5);
  });

  it("isolates the rate-limit bucket by IP", async () => {
    const fd = () =>
      makeFormData({
        email: "user@example.com",
        code: "12345678",
        password: VALID_PASSWORD,
        password_confirm: VALID_PASSWORD
      });
    headerMap = { "cf-connecting-ip": "10.0.0.1" };
    for (let i = 0; i < 5; i++) {
      await resetPasswordAction(undefined, fd());
    }
    const blocked = await resetPasswordAction(undefined, fd());
    expect(blocked.error).toBe("Too many attempts. Try again in a few minutes.");
    // Switch IP — should still be allowed.
    headerMap = { "cf-connecting-ip": "10.0.0.2" };
    const allowed = await resetPasswordAction(undefined, fd());
    expect(allowed.error).toContain("invalid or expired");
  });

  it("prefers cf-connecting-ip over x-forwarded-for", async () => {
    headerMap = {
      "cf-connecting-ip": "10.0.0.99",
      "x-forwarded-for": "10.0.0.1, 10.0.0.2"
    };
    const fd = () =>
      makeFormData({
        email: "user@example.com",
        code: "12345678",
        password: VALID_PASSWORD,
        password_confirm: VALID_PASSWORD
      });
    for (let i = 0; i < 5; i++) {
      await resetPasswordAction(undefined, fd());
    }
    const blocked = await resetPasswordAction(undefined, fd());
    expect(blocked.error).toBe("Too many attempts. Try again in a few minutes.");
    // Now drop cf-connecting-ip but keep the same x-forwarded-for. If the
    // action keyed by xff, this would still be blocked. The fact it goes
    // through proves cf-connecting-ip won.
    headerMap = { "x-forwarded-for": "10.0.0.1, 10.0.0.2" };
    const allowed = await resetPasswordAction(undefined, fd());
    expect(allowed.error).toContain("invalid or expired");
  });
});

describe("rate-limit take() helper", () => {
  beforeEach(() => {
    _resetAllForTesting();
  });

  it("allows up to LIMIT requests in the window then denies", () => {
    const opts = {
      bucket: "test",
      limit: 3,
      windowMinutes: 15,
      identifier: "ip-A"
    };
    expect(take(opts).allowed).toBe(true);
    expect(take(opts).allowed).toBe(true);
    expect(take(opts).allowed).toBe(true);
    expect(take(opts).allowed).toBe(false);
    expect(take(opts).allowed).toBe(false);
  });

  it("isolates buckets by identifier", () => {
    const a = { bucket: "test", limit: 2, windowMinutes: 15, identifier: "ip-A" };
    const b = { bucket: "test", limit: 2, windowMinutes: 15, identifier: "ip-B" };
    expect(take(a).allowed).toBe(true);
    expect(take(a).allowed).toBe(true);
    expect(take(a).allowed).toBe(false);
    // ip-B's bucket is independent.
    expect(take(b).allowed).toBe(true);
    expect(take(b).allowed).toBe(true);
    expect(take(b).allowed).toBe(false);
  });

  it("isolates buckets by bucket name", () => {
    const a = {
      bucket: "bucket-a",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip"
    };
    const b = {
      bucket: "bucket-b",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip"
    };
    expect(take(a).allowed).toBe(true);
    expect(take(a).allowed).toBe(false);
    expect(take(b).allowed).toBe(true);
  });

  it("resets after the window elapses", () => {
    const now = 1_000_000;
    const spy = vi.spyOn(Date, "now").mockReturnValue(now);
    const opts = {
      bucket: "test",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip-A"
    };
    expect(take(opts).allowed).toBe(true);
    expect(take(opts).allowed).toBe(false);
    // Advance past the 15-min window.
    spy.mockReturnValue(now + 16 * 60 * 1000);
    expect(take(opts).allowed).toBe(true);
    spy.mockRestore();
  });

  it("retryAfterSec stays positive within the window", () => {
    const now = 1_000_000;
    const spy = vi.spyOn(Date, "now").mockReturnValue(now);
    const opts = {
      bucket: "test",
      limit: 5,
      windowMinutes: 15,
      identifier: "ip-A"
    };
    take(opts);
    spy.mockReturnValue(now + 60_000);
    const result = take(opts);
    expect(result.retryAfterSec).toBeGreaterThan(0);
    expect(result.retryAfterSec).toBeLessThanOrEqual(15 * 60);
    spy.mockRestore();
  });
});
