import "server-only";

/**
 * Returns the EVENT_HASH_SALT used to anonymise ip/ua values across the
 * telemetry surface (api/events route, recovery_otp_attempts emit, etc).
 *
 * In production a missing salt means hashes are SHA-256(ip), which is
 * trivially reversible from the public IP space; we throw so the deploy
 * fails loudly instead of silently downgrading anonymisation. In dev/CI
 * we tolerate the empty-string fallback so contributors don't need to
 * configure a salt to run the test suite.
 */
export function getEventHashSalt(): string {
  const salt = process.env.EVENT_HASH_SALT;
  if (salt) return salt;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "EVENT_HASH_SALT is required in production to anonymise ip/ua hashes",
    );
  }
  return "";
}
