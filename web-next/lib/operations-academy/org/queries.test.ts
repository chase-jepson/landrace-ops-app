// web-next/lib/operations-academy/org/queries.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import {
  deriveMemberRequiredProgress,
  getRoleHeldCounts,
  getSeatMath,
  listOrgAdmins,
  listOrgRoster
} from "./queries";

describe("deriveMemberRequiredProgress", () => {
  it("returns zero progress when role has no required courses", () => {
    const result = deriveMemberRequiredProgress({
      userId: "u-1",
      roleSlug: "front-of-house",
      requiredCourseIdsByRole: { "front-of-house": [] },
      completedCourseIdsByUser: { "u-1": new Set(["c-1"]) },
      acceptedInviteAt: "2026-04-01T00:00:00Z",
      overdueDays: 30,
      now: new Date("2026-04-29T00:00:00Z")
    });
    expect(result.totalRequired).toBe(0);
    expect(result.totalCompleted).toBe(0);
    expect(result.pctComplete).toBe(0);
    expect(result.isOverdue).toBe(false);
  });

  it("returns null role progress when member has no role", () => {
    const result = deriveMemberRequiredProgress({
      userId: "u-1",
      roleSlug: null,
      requiredCourseIdsByRole: {},
      completedCourseIdsByUser: { "u-1": new Set() },
      acceptedInviteAt: "2026-04-01T00:00:00Z",
      overdueDays: 30,
      now: new Date("2026-04-29T00:00:00Z")
    });
    expect(result.totalRequired).toBe(0);
    expect(result.isOverdue).toBe(false);
  });

  it("computes pctComplete correctly", () => {
    const result = deriveMemberRequiredProgress({
      userId: "u-1",
      roleSlug: "manager",
      requiredCourseIdsByRole: {
        manager: ["c-1", "c-2", "c-3", "c-4"]
      },
      completedCourseIdsByUser: { "u-1": new Set(["c-1", "c-2"]) },
      acceptedInviteAt: "2026-04-01T00:00:00Z",
      overdueDays: 60,
      now: new Date("2026-04-29T00:00:00Z")
    });
    expect(result.totalRequired).toBe(4);
    expect(result.totalCompleted).toBe(2);
    expect(result.pctComplete).toBe(50);
    expect(result.isOverdue).toBe(false); // 28 days < 60
  });

  it("flags overdue when accepted_invite_at older than overdueDays and not 100%", () => {
    const result = deriveMemberRequiredProgress({
      userId: "u-1",
      roleSlug: "manager",
      requiredCourseIdsByRole: { manager: ["c-1", "c-2"] },
      completedCourseIdsByUser: { "u-1": new Set(["c-1"]) },
      acceptedInviteAt: "2026-03-01T00:00:00Z",
      overdueDays: 30,
      now: new Date("2026-04-29T00:00:00Z")
    });
    expect(result.isOverdue).toBe(true);
  });

  it("does not flag overdue when 100% complete even if past deadline", () => {
    const result = deriveMemberRequiredProgress({
      userId: "u-1",
      roleSlug: "manager",
      requiredCourseIdsByRole: { manager: ["c-1"] },
      completedCourseIdsByUser: { "u-1": new Set(["c-1"]) },
      acceptedInviteAt: "2026-01-01T00:00:00Z",
      overdueDays: 30,
      now: new Date("2026-04-29T00:00:00Z")
    });
    expect(result.isOverdue).toBe(false);
  });
});

// Phase 3.2 review H-3: confirm listOrgRoster scopes user_profiles
// (and the auth.users email lookup) to the org's actual members instead
// of pulling every user_profile row in the project.
describe("listOrgRoster scoping", () => {
  beforeEach(() => vi.clearAllMocks());

  it("filters user_profiles to the org's member ids and never to a foreign org's members", async () => {
    // Org A has u-a1 + u-a2; Org B has u-b1. The roster loader must
    // never return Org B's profile when called for Org A.
    const orgAMembers = [
      {
        user_id: "u-a1",
        role: "admin",
        role_slug: "owner",
        joined_at: "2026-04-01T00:00:00Z",
        accepted_invite_at: null,
        deactivated_at: null
      },
      {
        user_id: "u-a2",
        role: "member",
        role_slug: "front-of-house",
        joined_at: "2026-04-02T00:00:00Z",
        accepted_invite_at: "2026-04-02T00:00:00Z",
        deactivated_at: null
      }
    ];

    const profilesFor = (ids: string[]) =>
      [
        { user_id: "u-a1", display_name: "Alex" },
        { user_id: "u-a2", display_name: "Avery" },
        { user_id: "u-b1", display_name: "LEAK FROM ORG B" }
      ].filter((p) => ids.includes(p.user_id));

    let userProfilesInArgs: string[] | null = null;

    const fakeClient = {
      from: vi.fn((table: string) => {
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockResolvedValue({ data: orgAMembers })
          };
        }
        if (table === "organization_member_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockResolvedValue({ data: [] })
          };
        }
        if (table === "organization_invites") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockResolvedValue({ data: [] })
          };
        }
        if (table === "user_profiles") {
          return {
            select: vi.fn().mockReturnThis(),
            in: vi.fn((_col: string, ids: string[]) => {
              userProfilesInArgs = ids;
              return Promise.resolve({ data: profilesFor(ids) });
            })
          };
        }
        throw new Error(`unexpected table ${table}`);
      }),
      auth: {
        admin: {
          // Wave 9 (ECC supabase/M-11): listUsers swap. The roster loader
          // now calls getUserById once per requested user id; the mock
          // dispatches by id.
          getUserById: vi.fn(async (id: string) => {
            const lookup: Record<string, { id: string; email: string }> = {
              "u-a1": { id: "u-a1", email: "alex@orga.test" },
              "u-a2": { id: "u-a2", email: "avery@orga.test" },
              "u-b1": { id: "u-b1", email: "leak@orgb.test" }
            };
            const user = lookup[id];
            if (!user) return { data: { user: null }, error: null };
            return { data: { user }, error: null };
          })
        }
      }
    };

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(fakeClient);

    const result = await listOrgRoster("org-a");

    // The user_profiles loader was called with .in("user_id", [<member ids>]).
    expect(userProfilesInArgs).not.toBeNull();
    expect(new Set(userProfilesInArgs ?? [])).toEqual(new Set(["u-a1", "u-a2"]));
    // No foreign org member id leaked in.
    expect((userProfilesInArgs ?? []).includes("u-b1")).toBe(false);

    // Roster only contains Org A's members — never Org B's.
    const rosterIds = result.members.map((m) => m.userId);
    expect(new Set(rosterIds)).toEqual(new Set(["u-a1", "u-a2"]));
    expect(rosterIds.includes("u-b1")).toBe(false);
    // Display names came from the (scoped) profile fetch.
    const alex = result.members.find((m) => m.userId === "u-a1");
    expect(alex?.displayName).toBe("Alex");
    expect(alex?.email).toBe("alex@orga.test");
  });

  it("skips the user_profiles fetch entirely when the org has no members", async () => {
    let userProfilesCalled = false;

    const fakeClient = {
      from: vi.fn((table: string) => {
        if (table === "user_profiles") {
          userProfilesCalled = true;
          return {
            select: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [] })
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockResolvedValue({ data: [] })
        };
      }),
      auth: {
        admin: {
          // Wave 9 (ECC supabase/M-11): empty org never resolves an id, so
          // getUserById is never called; we provide a stub for safety.
          getUserById: vi.fn(async () => ({ data: { user: null }, error: null }))
        }
      }
    };

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(fakeClient);

    const result = await listOrgRoster("org-empty");

    expect(result.members).toEqual([]);
    expect(result.invites).toEqual([]);
    // Empty org should not pull any user_profile rows at all.
    expect(userProfilesCalled).toBe(false);
  });
});

// Wave 11 (ECC test-coverage M-11): cross-org leak coverage for the
// remaining standalone loaders in queries.ts. Each function MUST scope
// its supabase queries with .eq("org_id", <requested-org-id>); these
// tests assert the eq() call was made with the right value and that
// foreign-org data is never folded into the result.
//
// Note: user_course_access does not exist as a standalone export in
// queries.ts (skipped per audit guidance — do not invent code paths).
// organization_invites and organization_member_stores are queried only
// inside listOrgRoster (covered by the H-3 test above), not as
// standalone exports — so the cross-org tests below target getSeatMath,
// listOrgAdmins, and getRoleHeldCounts (the three remaining exports
// that touch org-scoped tables).

describe("getSeatMath cross-org scoping", () => {
  beforeEach(() => vi.clearAllMocks());

  it("filters organization_members and organization_invites by the requested org_id", async () => {
    // Arrange: capture every (table, eq column, eq value) the function uses.
    const eqCalls: Array<{ table: string; col: string; value: string }> = [];

    const fakeClient = {
      from: vi.fn((table: string) => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn((col: string, value: string) => {
          eqCalls.push({ table, col, value });
          // Return foreign-org rows on purpose. If the function ever
          // consumed unfiltered data, the resulting consumed-seat count
          // would include the leaked rows. We assert that doesn't happen.
          if (table === "organization_members") {
            return Promise.resolve({
              data: [{ deactivated_at: null }, { deactivated_at: null }]
            });
          }
          if (table === "organization_invites") {
            return Promise.resolve({
              data: [
                { accepted_at: null, expires_at: "2099-01-01T00:00:00Z" }
              ]
            });
          }
          return Promise.resolve({ data: [] });
        })
      }))
    };

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      fakeClient
    );

    // Act
    const result = await getSeatMath("org-a", 10);

    // Assert: every org-scoped query used the requested org_id.
    const memberFilters = eqCalls.filter((c) => c.table === "organization_members");
    const inviteFilters = eqCalls.filter((c) => c.table === "organization_invites");
    expect(memberFilters.length).toBeGreaterThan(0);
    expect(inviteFilters.length).toBeGreaterThan(0);
    for (const filter of [...memberFilters, ...inviteFilters]) {
      expect(filter.col).toBe("org_id");
      expect(filter.value).toBe("org-a");
    }

    // Sanity: 2 active members + 1 pending invite = 3 consumed.
    expect(result.consumed).toBe(3);
  });
});

describe("listOrgAdmins cross-org scoping", () => {
  beforeEach(() => vi.clearAllMocks());

  it("scopes the organization_admins lookup to the requested org and never returns foreign user_ids", async () => {
    // Arrange
    let capturedFilter: { col: string; value: string } | null = null;

    // Mock backend pretends to return an admin from a foreign org if the
    // filter is missing. The fake honours the .eq() filter and only
    // returns matching rows — so a correctly scoped call returns just
    // org-a admins.
    const allAdmins = [
      { org_id: "org-a", user_id: "u-a-admin" },
      { org_id: "org-b", user_id: "u-b-admin" }
    ];

    const fakeClient = {
      from: vi.fn((table: string) => {
        if (table !== "organization_admins") {
          throw new Error(`unexpected table ${table}`);
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn((col: string, value: string) => {
            capturedFilter = { col, value };
            const matching = allAdmins
              .filter((r) => r.org_id === value)
              .map((r) => ({ user_id: r.user_id }));
            return Promise.resolve({ data: matching });
          })
        };
      })
    };

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      fakeClient
    );

    // Act
    const result = await listOrgAdmins("org-a");

    // Assert
    expect(capturedFilter).toEqual({ col: "org_id", value: "org-a" });
    expect(result).toEqual(["u-a-admin"]);
    expect(result).not.toContain("u-b-admin");
  });
});

describe("getRoleHeldCounts cross-org scoping", () => {
  beforeEach(() => vi.clearAllMocks());

  it("filters both organization_roles and organization_members by the requested org_id and never counts foreign role_slugs", async () => {
    // Arrange: both tables hold rows for org-a and org-b. The fake
    // backend honours the .eq() filter — so if the function fails to
    // scope, the count would include the org-b "manager" assignment.
    const eqCalls: Array<{ table: string; col: string; value: string }> = [];

    const allRoles = [
      { org_id: "org-a", id: "role-a-mgr", slug: "manager" },
      { org_id: "org-b", id: "role-b-mgr", slug: "manager" }
    ];
    const allMembers = [
      // org-a: 1 manager
      { org_id: "org-a", role_slug: "manager" },
      // org-b: 5 managers (would inflate org-a's count if not scoped)
      { org_id: "org-b", role_slug: "manager" },
      { org_id: "org-b", role_slug: "manager" },
      { org_id: "org-b", role_slug: "manager" },
      { org_id: "org-b", role_slug: "manager" },
      { org_id: "org-b", role_slug: "manager" }
    ];

    const fakeClient = {
      from: vi.fn((table: string) => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn((col: string, value: string) => {
          eqCalls.push({ table, col, value });
          if (table === "organization_roles") {
            const matching = allRoles
              .filter((r) => r.org_id === value)
              .map((r) => ({ id: r.id, slug: r.slug }));
            return Promise.resolve({ data: matching });
          }
          if (table === "organization_members") {
            const matching = allMembers
              .filter((m) => m.org_id === value)
              .map((m) => ({ role_slug: m.role_slug }));
            return Promise.resolve({ data: matching });
          }
          return Promise.resolve({ data: [] });
        })
      }))
    };

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      fakeClient
    );

    // Act
    const counts = await getRoleHeldCounts("org-a");

    // Assert: each underlying query used the requested org_id.
    const filters = eqCalls.filter(
      (c) => c.table === "organization_roles" || c.table === "organization_members"
    );
    expect(filters.length).toBeGreaterThanOrEqual(2);
    for (const filter of filters) {
      expect(filter.col).toBe("org_id");
      expect(filter.value).toBe("org-a");
    }

    // Org-A has exactly 1 member holding the manager role; org-B's
    // 5 managers must not be folded in.
    expect(counts["role-a-mgr"]).toBe(1);
    // The foreign role id never appears as a key.
    expect(counts["role-b-mgr"]).toBeUndefined();
  });
});
