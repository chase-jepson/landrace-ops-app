import { describe, it, expect } from "vitest";
import { safeNext, withNext } from "@/lib/auth/safe-next";

describe("safeNext", () => {
  it("accepts a same-origin relative path", () => {
    expect(safeNext("/operations-academy/core-cannabis/intro")).toBe(
      "/operations-academy/core-cannabis/intro"
    );
    expect(safeNext("/market-scan")).toBe("/market-scan");
  });

  it("rejects absent / empty values", () => {
    expect(safeNext(null)).toBeNull();
    expect(safeNext(undefined)).toBeNull();
    expect(safeNext("")).toBeNull();
  });

  it("rejects absolute URLs (open-redirect guard)", () => {
    expect(safeNext("https://evil.com")).toBeNull();
    expect(safeNext("http://evil.com/path")).toBeNull();
  });

  it("rejects protocol-relative and backslash tricks", () => {
    expect(safeNext("//evil.com")).toBeNull();
    expect(safeNext("/\\evil.com")).toBeNull();
  });

  it("rejects values that do not start with a slash", () => {
    expect(safeNext("operations-academy")).toBeNull();
    expect(safeNext("javascript:alert(1)")).toBeNull();
  });
});

describe("withNext", () => {
  it("appends a validated next as a query param", () => {
    expect(withNext("/signup", "/market-scan")).toBe("/signup?next=%2Fmarket-scan");
  });

  it("uses & when the path already has a query string", () => {
    expect(withNext("/auth/callback?code=x", "/market-scan")).toBe(
      "/auth/callback?code=x&next=%2Fmarket-scan"
    );
  });

  it("is a no-op for unsafe / absent next", () => {
    expect(withNext("/signup", null)).toBe("/signup");
    expect(withNext("/signup", "https://evil.com")).toBe("/signup");
    expect(withNext("/signup", "//evil.com")).toBe("/signup");
  });
});
