"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { createServerClient } from "@/lib/supabase-server";
import { take } from "@/lib/auth/rate-limit";
import { emitEventServer } from "@/lib/telemetry-server";
import { getEventHashSalt } from "@/lib/event-hash";

export interface ResetPasswordState {
  ok: boolean;
  error?: string;
  fieldErrors?: { email?: string; code?: string; password?: string };
}

const schema = z
  .object({
    email: z.string().trim().email("Enter a valid email address."),
    // Supabase emits 8-digit recovery codes by default
    // (commit 5b33957). Lock to exactly 8 digits — the prior 6-10 range
    // accepted 6-digit guesses against a 100x larger search space.
    code: z
      .string()
      .trim()
      .regex(/^\d{8}$/, "Enter the code from your email."),
    password: z.string().min(8, "Password must be at least 8 characters."),
    password_confirm: z.string()
  })
  .refine((data) => data.password === data.password_confirm, {
    message: "Passwords do not match.",
    path: ["password"]
  });

// Phase 3.1 H-2 rate-limit knobs. 5 attempts per 15 minutes per IP gives
// ~6 windows/hour — well below Supabase's per-user backstop while leaving
// enough headroom for a real user fat-fingering their code.
const RATE_LIMIT_BUCKET = "recovery_otp";
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MIN = 15;

function clientIpFromHeaders(h: Headers): string {
  // Cloudflare sets cf-connecting-ip on every Worker request. Fall back to
  // x-forwarded-for first hop for tests / local dev. Sentinel ensures the
  // map key is non-empty even when both headers are missing.
  const cf = h.get("cf-connecting-ip");
  if (cf) return cf;
  const xff = h.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "0.0.0.0";
}

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export async function resetPasswordAction(
  _prev: ResetPasswordState | undefined,
  formData: FormData
): Promise<ResetPasswordState> {
  const parsed = schema.safeParse({
    email: formData.get("email"),
    code: formData.get("code"),
    password: formData.get("password"),
    password_confirm: formData.get("password_confirm")
  });
  if (!parsed.success) {
    const fieldErrors: ResetPasswordState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === "email" || key === "code" || key === "password") {
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
    }
    return { ok: false, fieldErrors };
  }

  // per-IP rate limit BEFORE we hit Supabase. The take()
  // call increments unconditionally so a sustained attacker keeps pushing
  // the reset window out. Generic message — never hint that "you got the
  // OTP partially right" or that the email exists.
  const headerStore = await headers();
  const ip = clientIpFromHeaders(headerStore);
  const verdict = take({
    bucket: RATE_LIMIT_BUCKET,
    limit: RATE_LIMIT_MAX_ATTEMPTS,
    windowMinutes: RATE_LIMIT_WINDOW_MIN,
    identifier: ip
  });
  // Phase 3.1 H-2 follow-up: emit a typed `recovery_otp_attempts` event on
  // EVERY attempt (allowed or denied). Lets admin detect bursts that
  // partially evade the per-Cloudflare-isolate counter. ip_hash mirrors the
  // /api/events convention (salted SHA-256) so the IP never lands raw.
  const ipHash = await sha256Hex(getEventHashSalt() + ip);
  await emitEventServer({
    event_type: "recovery_otp_attempts",
    properties: {
      ip_hash: ipHash,
      attempt_count: verdict.attemptCount,
      allowed: verdict.allowed,
      retry_after_sec: verdict.retryAfterSec
    }
  });
  if (!verdict.allowed) {
    return {
      ok: false,
      error: "Too many attempts. Try again in a few minutes."
    };
  }

  const supabase = await createServerClient();

  // Verify the recovery OTP. On success Supabase mints a session and the
  // server-bound client writes it to the auth cookies, which then lets
  // updateUser() change the password.
  const verifyResult = await supabase.auth.verifyOtp({
    email: parsed.data.email,
    token: parsed.data.code,
    type: "recovery"
  });
  if (verifyResult.error) {
    return {
      ok: false,
      error: "That code is invalid or expired. Request a new one from the sign-in page."
    };
  }

  const { error: pwErr } = await supabase.auth.updateUser({
    password: parsed.data.password
  });
  if (pwErr) {
    return { ok: false, error: pwErr.message };
  }

  redirect("/operations-academy");
}
