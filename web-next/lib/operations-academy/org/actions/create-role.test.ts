// web-next/lib/operations-academy/org/actions/create-role.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { createRoleAction } from "./create-role";

function makeFormData(values: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) {
    if (Array.isArray(v)) v.forEach((entry) => fd.append(k, entry));
    else fd.append(k, v);
  }
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

/**
 * Builds a service-role client mock that returns:
 *   - `existingSlugs` for the slug-collision lookup on organization_roles
 *   - `coursesFound` for the validation lookup on courses
 *   - exposes the role-insert + mapping-insert spies for assertion
 */
function makeClient({
  existingSlugs = [] as string[],
  coursesFound = [] as Array<{ id: string }>,
  newRoleId = "r-new"
} = {}) {
  const insertRoleSpy = vi.fn().mockReturnValue({
    select: vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue({ data: { id: newRoleId }, error: null })
    })
  });
  const insertMappingSpy = vi.fn().mockResolvedValue({ error: null });

  const client = {
    from: vi.fn((table: string) => {
      if (table === "organization_roles") {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          ilike: vi.fn().mockResolvedValue({
            data: existingSlugs.map((slug) => ({ slug }))
          }),
          insert: insertRoleSpy
        };
      }
      if (table === "courses") {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockResolvedValue({ data: coursesFound })
        };
      }
      if (table === "organization_role_required_courses") {
        return { insert: insertMappingSpy };
      }
      return {};
    })
  };
  return { client, insertRoleSpy, insertMappingSpy };
}

describe("createRoleAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("returns fieldError when name is missing", async () => {
    const result = await createRoleAction(undefined, makeFormData({ course_ids: [] }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.name).toBeDefined();
  });

  it("returns fieldError when name has no alphanumeric characters (cannot derive slug)", async () => {
    const { client } = makeClient();
    (createServiceRoleClient as Mock).mockReturnValue(client);

    const result = await createRoleAction(
      undefined,
      makeFormData({ name: "!!!", course_ids: [] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.name).toBeDefined();
  });

  it("auto-derives slug from name on happy path", async () => {
    const { client, insertRoleSpy } = makeClient({
      coursesFound: [{ id: "c-1" }, { id: "c-2" }]
    });
    (createServiceRoleClient as Mock).mockReturnValue(client);

    const result = await createRoleAction(
      undefined,
      makeFormData({ name: "Floor Lead", course_ids: ["c-1", "c-2"] })
    );
    expect(result.ok).toBe(true);
    // Inserted role should carry slug "floor-lead"
    const insertArgs = insertRoleSpy.mock.calls[0][0];
    expect(insertArgs.slug).toBe("floor-lead");
    expect(insertArgs.name).toBe("Floor Lead");
  });

  it("appends a numeric suffix when the derived slug collides", async () => {
    const { client, insertRoleSpy } = makeClient({
      existingSlugs: ["manager"],
      coursesFound: []
    });
    (createServiceRoleClient as Mock).mockReturnValue(client);

    const result = await createRoleAction(
      undefined,
      makeFormData({ name: "Manager", course_ids: [] })
    );
    expect(result.ok).toBe(true);
    expect(insertRoleSpy.mock.calls[0][0].slug).toBe("manager-2");
  });

  it("escalates the suffix when -2 is also taken", async () => {
    const { client, insertRoleSpy } = makeClient({
      existingSlugs: ["manager", "manager-2"],
      coursesFound: []
    });
    (createServiceRoleClient as Mock).mockReturnValue(client);

    const result = await createRoleAction(
      undefined,
      makeFormData({ name: "Manager", course_ids: [] })
    );
    expect(result.ok).toBe(true);
    expect(insertRoleSpy.mock.calls[0][0].slug).toBe("manager-3");
  });

  it("rejects when a course_id does not exist", async () => {
    const { client } = makeClient({
      coursesFound: [{ id: "c-1" }] // only 1 found, 2 requested
    });
    (createServiceRoleClient as Mock).mockReturnValue(client);

    const result = await createRoleAction(
      undefined,
      makeFormData({ name: "Cashier", course_ids: ["c-1", "c-nonexistent"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/course/i);
  });

  it("creates role with no course_ids on happy path", async () => {
    const { client, insertRoleSpy } = makeClient({ existingSlugs: [], coursesFound: [] });
    (createServiceRoleClient as Mock).mockReturnValue(client);

    const result = await createRoleAction(
      undefined,
      makeFormData({ name: "Cashier", course_ids: [] })
    );
    expect(result.ok).toBe(true);
    expect(insertRoleSpy).toHaveBeenCalled();
  });
});
