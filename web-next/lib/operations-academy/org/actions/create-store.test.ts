// web-next/lib/operations-academy/org/actions/create-store.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { createStoreAction } from "./create-store";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

describe("createStoreAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("returns fieldError when name is missing", async () => {
    const result = await createStoreAction(undefined, makeFormData({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.name).toBeDefined();
  });

  it("returns fieldError when name is empty string", async () => {
    const result = await createStoreAction(undefined, makeFormData({ name: "   " }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.name).toBeDefined();
  });

  it("rejects when store name already exists in org", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { id: "s-existing" } })
          };
        }
        return {};
      })
    });

    const result = await createStoreAction(undefined, makeFormData({ name: "Main Store" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/already exists/i);
  });

  it("inserts store on happy path", async () => {
    const insertSpy = vi.fn().mockResolvedValue({ error: null });

    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null }),
            insert: insertSpy
          };
        }
        return {};
      })
    });

    const result = await createStoreAction(undefined, makeFormData({ name: "Downtown" }));
    expect(result.ok).toBe(true);
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ org_id: "o-1", name: "Downtown" })
    );
  });

  it("returns error when insert fails", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null }),
            insert: vi.fn().mockResolvedValue({ error: { message: "db error" } })
          };
        }
        return {};
      })
    });

    const result = await createStoreAction(undefined, makeFormData({ name: "Downtown" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeTruthy();
  });
});
