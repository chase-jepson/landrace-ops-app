// web-next/lib/operations-academy/org/seats.ts
import type { SeatMath } from "./types";

interface ComputeInput {
  cap: number;
  members: Array<{ deactivatedAt: string | null }>;
  invites: Array<{ acceptedAt: string | null; expiresAt: string }>;
  now: Date;
}

/**
 * Pure function. Computes seat consumption per the spec rule:
 *   consumed = count(members, active or deactivated)
 *            + count(invites where accepted_at IS NULL AND expires_at > now)
 *
 * Accepted invites are not double-counted because they exist as members.
 */
export function computeSeatMath(input: ComputeInput): SeatMath {
  const activeMembers = input.members.filter((m) => m.deactivatedAt === null).length;
  const deactivatedMembers = input.members.filter((m) => m.deactivatedAt !== null).length;
  const pendingInvites = input.invites.filter(
    (i) => i.acceptedAt === null && new Date(i.expiresAt) > input.now
  ).length;
  const consumed = activeMembers + deactivatedMembers + pendingInvites;
  const available = Math.max(0, input.cap - consumed);
  return {
    cap: input.cap,
    consumed,
    available,
    activeMembers,
    deactivatedMembers,
    pendingInvites
  };
}

export function canSendInvite(seats: { available: number }): boolean {
  return seats.available > 0;
}
