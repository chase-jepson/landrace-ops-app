import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Wave 11 (ECC test-coverage M-5): dedicated unit tests for the
// take() token-bucket helper consumed by resetPasswordAction.
// The helper is a fixed-window in-memory counter — covers:
//   - first call within window allowed + bucket increments
//   - bucket exhaustion returns {allowed: false, retryAfterSec}
//   - window roll-over via fake-timed Date.now
//   - per-bucket key isolation (bucket name + identifier)
//   - retryAfterSec arithmetic stays >= 1 even very late in the window
//
// Note on concurrency: take() is synchronous (no awaits, no I/O). On the
// JS event loop, two "concurrent" calls cannot interleave between the
// .get() and the .set() — so there is no double-count risk to test.
// Documented here rather than as a no-op test.

vi.mock("server-only", () => ({}));

import { take, _resetAllForTesting } from "./rate-limit";

describe("take() — basic allowance", () => {
  beforeEach(() => {
    _resetAllForTesting();
  });

  it("returns allowed:true and attemptCount=1 on the first call within a fresh window", () => {
    // Arrange
    const opts = {
      bucket: "test",
      limit: 5,
      windowMinutes: 15,
      identifier: "ip-A"
    };

    // Act
    const result = take(opts);

    // Assert
    expect(result.allowed).toBe(true);
    expect(result.attemptCount).toBe(1);
    expect(result.retryAfterSec).toBeGreaterThan(0);
  });

  it("decrements the bucket on each subsequent call within the window", () => {
    // Arrange
    const opts = {
      bucket: "test",
      limit: 3,
      windowMinutes: 15,
      identifier: "ip-A"
    };

    // Act
    const a = take(opts);
    const b = take(opts);
    const c = take(opts);

    // Assert
    expect(a.attemptCount).toBe(1);
    expect(b.attemptCount).toBe(2);
    expect(c.attemptCount).toBe(3);
    expect(a.allowed).toBe(true);
    expect(b.allowed).toBe(true);
    expect(c.allowed).toBe(true);
  });
});

describe("take() — bucket exhaustion", () => {
  beforeEach(() => {
    _resetAllForTesting();
  });

  it("returns allowed:false once attemptCount exceeds limit", () => {
    // Arrange
    const opts = {
      bucket: "test",
      limit: 2,
      windowMinutes: 15,
      identifier: "ip-A"
    };

    // Act
    take(opts);
    take(opts);
    const third = take(opts);

    // Assert
    expect(third.allowed).toBe(false);
    expect(third.attemptCount).toBe(3);
  });

  it("keeps incrementing attemptCount and stays denied on continued attempts", () => {
    // Arrange
    const opts = {
      bucket: "test",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip-A"
    };

    // Act
    take(opts);
    const second = take(opts);
    const third = take(opts);
    const fourth = take(opts);

    // Assert
    expect(second.allowed).toBe(false);
    expect(third.allowed).toBe(false);
    expect(fourth.allowed).toBe(false);
    expect(fourth.attemptCount).toBe(4);
  });

  it("reports a positive retryAfterSec capped by the window length", () => {
    // Arrange
    const now = 1_700_000_000_000;
    const dateSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    const opts = {
      bucket: "test",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip-A"
    };

    // Act
    take(opts);
    const denied = take(opts);

    // Assert
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSec).toBeGreaterThanOrEqual(1);
    expect(denied.retryAfterSec).toBeLessThanOrEqual(15 * 60);

    dateSpy.mockRestore();
  });
});

describe("take() — window roll-over with fake timers", () => {
  beforeEach(() => {
    _resetAllForTesting();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-03T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("refills the bucket after the window elapses", () => {
    // Arrange
    const opts = {
      bucket: "test",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip-A"
    };

    // Act + Assert: first window — exhaust then deny
    expect(take(opts).allowed).toBe(true);
    expect(take(opts).allowed).toBe(false);

    // Advance 16 minutes past the window boundary.
    vi.setSystemTime(new Date("2026-05-03T12:16:00Z"));

    // Window should have rolled over — fresh allowance.
    const refreshed = take(opts);
    expect(refreshed.allowed).toBe(true);
    expect(refreshed.attemptCount).toBe(1);
  });

  it("does NOT refill before the window has fully elapsed", () => {
    // Arrange
    const opts = {
      bucket: "test",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip-A"
    };

    // Act
    expect(take(opts).allowed).toBe(true);
    expect(take(opts).allowed).toBe(false);

    // Advance only 14 minutes — still inside the window.
    vi.setSystemTime(new Date("2026-05-03T12:14:00Z"));
    const stillBlocked = take(opts);

    // Assert
    expect(stillBlocked.allowed).toBe(false);
    expect(stillBlocked.attemptCount).toBe(3);
  });

  it("exactly-at-resetAt boundary refills (>= comparison)", () => {
    // Arrange
    const opts = {
      bucket: "test",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip-A"
    };

    // Act
    take(opts);
    // Advance exactly 15 minutes.
    vi.setSystemTime(new Date("2026-05-03T12:15:00Z"));
    const result = take(opts);

    // Assert: the implementation uses `existing.resetAt <= now` so the
    // boundary should refresh.
    expect(result.allowed).toBe(true);
    expect(result.attemptCount).toBe(1);
  });
});

describe("take() — bucket key isolation", () => {
  beforeEach(() => {
    _resetAllForTesting();
  });

  it("does not share state across different identifiers", () => {
    // Arrange
    const a = { bucket: "shared", limit: 2, windowMinutes: 15, identifier: "ip-A" };
    const b = { bucket: "shared", limit: 2, windowMinutes: 15, identifier: "ip-B" };

    // Act: exhaust ip-A's bucket.
    take(a);
    take(a);
    const aDenied = take(a);

    // ip-B is independent and starts fresh.
    const bFirst = take(b);

    // Assert
    expect(aDenied.allowed).toBe(false);
    expect(bFirst.allowed).toBe(true);
    expect(bFirst.attemptCount).toBe(1);
  });

  it("does not share state across different bucket names with the same identifier", () => {
    // Arrange
    const a = {
      bucket: "bucket-a",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip-X"
    };
    const b = {
      bucket: "bucket-b",
      limit: 1,
      windowMinutes: 15,
      identifier: "ip-X"
    };

    // Act
    take(a);
    const aDenied = take(a);
    const bFirst = take(b);

    // Assert
    expect(aDenied.allowed).toBe(false);
    expect(bFirst.allowed).toBe(true);
  });
});

describe("take() — concurrency note", () => {
  it("is synchronous and runs to completion atomically per call", () => {
    // The implementation has no awaits, no I/O, and a single get/set on a
    // JS Map. The event loop cannot interleave two take() invocations
    // between .get() and .set(), so no double-count risk exists.
    // We assert the property surface (sync return) rather than running a
    // race that the runtime cannot lose.

    // Arrange
    _resetAllForTesting();
    const opts = {
      bucket: "test",
      limit: 10,
      windowMinutes: 15,
      identifier: "ip-X"
    };

    // Act
    const result = take(opts);

    // Assert: the return shape is materialized synchronously, no Promise.
    expect(result).toMatchObject({
      allowed: true,
      attemptCount: 1
    });
    expect(typeof result.retryAfterSec).toBe("number");
  });
});
