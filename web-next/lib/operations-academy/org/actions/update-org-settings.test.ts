// web-next/lib/operations-academy/org/actions/update-org-settings.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { updateOrgSettingsAction } from "./update-org-settings";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

describe("updateOrgSettingsAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("rejects when neither name nor overdue_days is provided", async () => {
    const result = await updateOrgSettingsAction(undefined, makeFormData({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/at least one/i);
  });

  it("rejects when overdue_days is out of range (0)", async () => {
    const result = await updateOrgSettingsAction(
      undefined,
      makeFormData({ overdue_days: "0" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.overdue_days).toBeDefined();
  });

  it("rejects when overdue_days is out of range (366)", async () => {
    const result = await updateOrgSettingsAction(
      undefined,
      makeFormData({ overdue_days: "366" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.overdue_days).toBeDefined();
  });

  it("rejects when name is empty string", async () => {
    const result = await updateOrgSettingsAction(
      undefined,
      makeFormData({ name: "   " })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.name).toBeDefined();
  });

  it("updates with only name on happy path", async () => {
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null })
    });

    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organizations") {
          return { update: updateSpy };
        }
        return {};
      })
    });

    const result = await updateOrgSettingsAction(
      undefined,
      makeFormData({ name: "New Name" })
    );
    expect(result.ok).toBe(true);
    expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({ name: "New Name" }));
  });

  it("updates with only overdue_days on happy path", async () => {
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null })
    });

    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organizations") {
          return { update: updateSpy };
        }
        return {};
      })
    });

    const result = await updateOrgSettingsAction(
      undefined,
      makeFormData({ overdue_days: "45" })
    );
    expect(result.ok).toBe(true);
    expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({ overdue_days: 45 }));
  });

  it("updates both name and overdue_days together", async () => {
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null })
    });

    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organizations") {
          return { update: updateSpy };
        }
        return {};
      })
    });

    const result = await updateOrgSettingsAction(
      undefined,
      makeFormData({ name: "Updated Org", overdue_days: "60" })
    );
    expect(result.ok).toBe(true);
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Updated Org", overdue_days: 60 })
    );
  });

  it("returns error when update fails", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organizations") {
          return {
            update: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({ error: { message: "db error" } })
            })
          };
        }
        return {};
      })
    });

    const result = await updateOrgSettingsAction(
      undefined,
      makeFormData({ name: "New Name" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeTruthy();
  });
});
