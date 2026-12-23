// Shared types for the Operations Academy org-management surface.

export interface Organization {
  id: string;
  name: string;
  planTier: "none" | "single-store" | "multi-store" | "mso";
  seatCap: number;
  overdueDays: number;
  stripeCustomerId: string | null;
  createdAt: string;
}

export interface OrgStore {
  id: string;
  orgId: string;
  name: string;
  createdAt: string;
}

export interface OrgRole {
  id: string;
  orgId: string;
  slug: string;
  name: string;
  isDefault: boolean;
  createdAt: string;
}

export interface OrgRoleWithRequiredCourses extends OrgRole {
  requiredCourseIds: string[];
}

export type MemberStatus = "active" | "deactivated";

export interface OrgMember {
  orgId: string;
  userId: string;
  email: string;
  displayName: string | null;
  role: "admin" | "member";
  roleSlug: string | null;
  storeIds: string[];
  joinedAt: string;
  acceptedInviteAt: string | null;
  deactivatedAt: string | null;
  status: MemberStatus;
}

export type InviteStatus = "pending" | "accepted" | "expired" | "revoked";

export interface OrgInvite {
  id: string;
  orgId: string;
  email: string;
  invitedBy: string | null;
  roleSlug: string | null;
  storeIds: string[];
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
  status: InviteStatus;
}

export interface MemberRequiredProgress {
  userId: string;
  roleSlug: string | null;
  totalRequired: number;
  totalCompleted: number;
  pctComplete: number;
  isOverdue: boolean;
}

export interface SeatMath {
  cap: number;
  consumed: number;
  available: number;
  activeMembers: number;
  deactivatedMembers: number;
  pendingInvites: number;
}

export type ActionResult<T = void> =
  | (T extends void ? { ok: true; warning?: string } : { ok: true; data: T; warning?: string })
  | { ok: false; error: string; fieldErrors?: Record<string, string> };
