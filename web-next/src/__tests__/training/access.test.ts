import { describe, expect, it } from "vitest";

import { requireCourseAccess } from "@/lib/training/access";

// Operations Academy is FREE (2026-06-17): every course is granted to any
// signed-in account. The only gate is the free-account signup gate for
// anonymous visitors (#345). requireCourseAccess no longer touches the
// database, so these cases need no supabase mock.
describe("requireCourseAccess (free academy)", () => {
  it("returns needs_account for anonymous on core-cannabis (free, but account required)", async () => {
    const v = await requireCourseAccess(null, "core-cannabis");
    expect(v).toBe("needs_account");
  });

  it("returns needs_account for anonymous on any course", async () => {
    const v = await requireCourseAccess(null, "role-front-of-house");
    expect(v).toBe("needs_account");
  });

  it("returns granted for any signed-in user on core-cannabis", async () => {
    const v = await requireCourseAccess("user-1", "core-cannabis");
    expect(v).toBe("granted");
  });

  it("returns granted for any signed-in user on a former role course", async () => {
    const v = await requireCourseAccess("user-2", "role-front-of-house");
    expect(v).toBe("granted");
  });

  it("returns granted for any signed-in user on a former elective course", async () => {
    const v = await requireCourseAccess("user-3", "elective-product-expertise");
    expect(v).toBe("granted");
  });
});
