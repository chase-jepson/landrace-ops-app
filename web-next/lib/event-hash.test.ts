import { describe, it, expect, beforeEach, afterEach } from "vitest";

// Phase 3.1 M-6 (web-next): EVENT_HASH_SALT must fail-fast in production.
// Mirror the API-side IP_HASH_PEPPER pattern (api/db.py _assert_security_env).
// In dev/CI we tolerate the empty fallback so contributors don't need to
// configure a salt to run the suite — but production deploys MUST set it.

import { getEventHashSalt } from "./event-hash";

describe("getEventHashSalt", () => {
  let originalSalt: string | undefined;
  let originalNodeEnv: string | undefined;

  beforeEach(() => {
    originalSalt = process.env.EVENT_HASH_SALT;
    originalNodeEnv = process.env.NODE_ENV;
  });

  afterEach(() => {
    if (originalSalt === undefined) delete process.env.EVENT_HASH_SALT;
    else process.env.EVENT_HASH_SALT = originalSalt;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  it("returns the salt verbatim when EVENT_HASH_SALT is set", () => {
    process.env.EVENT_HASH_SALT = "rotateable-secret-2026";
    expect(getEventHashSalt()).toBe("rotateable-secret-2026");
  });

  it("returns the salt in production when EVENT_HASH_SALT is set", () => {
    process.env.EVENT_HASH_SALT = "prod-salt";
    process.env.NODE_ENV = "production";
    expect(getEventHashSalt()).toBe("prod-salt");
  });

  it("throws in production when EVENT_HASH_SALT is unset", () => {
    delete process.env.EVENT_HASH_SALT;
    process.env.NODE_ENV = "production";
    expect(() => getEventHashSalt()).toThrow(/EVENT_HASH_SALT/);
  });

  it("throws in production when EVENT_HASH_SALT is empty string", () => {
    process.env.EVENT_HASH_SALT = "";
    process.env.NODE_ENV = "production";
    expect(() => getEventHashSalt()).toThrow(/EVENT_HASH_SALT/);
  });

  it("returns empty string in non-production when EVENT_HASH_SALT is unset", () => {
    delete process.env.EVENT_HASH_SALT;
    process.env.NODE_ENV = "test";
    expect(getEventHashSalt()).toBe("");
  });

  it("returns empty string in development when EVENT_HASH_SALT is unset", () => {
    delete process.env.EVENT_HASH_SALT;
    process.env.NODE_ENV = "development";
    expect(getEventHashSalt()).toBe("");
  });
});
