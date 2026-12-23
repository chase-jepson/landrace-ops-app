// web-next/lib/operations-academy/org/seats.test.ts
import { describe, it, expect } from "vitest";
import { computeSeatMath, canSendInvite } from "./seats";

describe("computeSeatMath", () => {
  it("counts active + deactivated members + valid pending invites", () => {
    const now = new Date("2026-04-29T12:00:00Z");
    const result = computeSeatMath({
      cap: 10,
      members: [
        { deactivatedAt: null },
        { deactivatedAt: null },
        { deactivatedAt: "2026-04-01T00:00:00Z" }
      ],
      invites: [
        { acceptedAt: null, expiresAt: "2026-05-06T00:00:00Z" },
        { acceptedAt: null, expiresAt: "2026-04-20T00:00:00Z" }, // expired, ignored
        { acceptedAt: "2026-04-15T00:00:00Z", expiresAt: "2026-04-22T00:00:00Z" } // accepted -> already a member, ignored here
      ],
      now
    });
    expect(result.activeMembers).toBe(2);
    expect(result.deactivatedMembers).toBe(1);
    expect(result.pendingInvites).toBe(1);
    expect(result.consumed).toBe(4);
    expect(result.available).toBe(6);
  });

  it("never returns negative available", () => {
    const result = computeSeatMath({
      cap: 0,
      members: [{ deactivatedAt: null }],
      invites: [],
      now: new Date()
    });
    expect(result.available).toBe(0);
  });
});

describe("canSendInvite", () => {
  it("allows send when seats available > 0", () => {
    expect(canSendInvite({ available: 3 })).toBe(true);
  });
  it("blocks send when no seats available", () => {
    expect(canSendInvite({ available: 0 })).toBe(false);
  });
});
