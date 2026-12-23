import "server-only";

// Small in-memory rate limiter for the password-recovery action. It counts per
// Worker isolate, so Supabase's own per-user limit stays the main protection.

interface Window {
  count: number;
  // Wall-clock ms when the window resets.
  resetAt: number;
}

const STORE = new Map<string, Window>();

export interface RateLimitResult {
  /** True when the caller is under the limit and should be served. */
  allowed: boolean;
  /** Seconds until the window resets. Useful for Retry-After hints. */
  retryAfterSec: number;
  /** Total attempts observed in the current window (post-increment). */
  attemptCount: number;
}

interface Options {
  /** Logical bucket name, e.g. "recovery_otp". Prevents key collisions. */
  bucket: string;
  /** Per-window cap. Caller is allowed exactly this many `take()` calls. */
  limit: number;
  /** Window size in minutes. */
  windowMinutes: number;
  /** Caller identifier, e.g. an IP address. */
  identifier: string;
}

/**
 * Increment the bucket and report whether the caller is under the limit.
 *
 * The increment runs even when `allowed === false` so that a sustained
 * attacker pushes the window further out — the equivalent of a sliding
 * lockout. Reset happens lazily on the next call after `resetAt`.
 */
export function take(options: Options): RateLimitResult {
  const { bucket, limit, windowMinutes, identifier } = options;
  const key = `${bucket}:${identifier}`;
  const now = Date.now();
  const windowMs = windowMinutes * 60 * 1000;

  const existing = STORE.get(key);
  if (!existing || existing.resetAt <= now) {
    STORE.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      retryAfterSec: Math.ceil(windowMs / 1000),
      attemptCount: 1
    };
  }

  existing.count += 1;
  STORE.set(key, existing);
  const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  return {
    allowed: existing.count <= limit,
    retryAfterSec,
    attemptCount: existing.count
  };
}

/** Test-only helper to reset all buckets. */
export function _resetAllForTesting(): void {
  STORE.clear();
}
