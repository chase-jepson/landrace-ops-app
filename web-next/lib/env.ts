/**
 * Public env-var accessors with production fail-fast.
 *
 * Each helper returns the env var when set. In production a missing value
 * throws; in dev/test the empty-string fallback is preserved so contributors
 * can run the suite without configuring every env (review L-1 / L-2
 * web-next).
 *
 * `NEXT_PUBLIC_*` vars are inlined at build time, so a missing prod value
 * surfaces during `next build`, not at runtime — exactly when we want it.
 */

function isProd(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Base URL for the FastAPI backend (e.g. `https://api.landraceops.com`).
 * Empty string means "same-origin" — fine in dev, dangerous in prod where
 * the API actually lives on a different host.
 */
export function getApiBaseUrl(): string {
  const v = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (v) return v;
  if (isProd()) {
    throw new Error(
      "NEXT_PUBLIC_API_BASE_URL is required in production; same-origin fallback would silently break every API call",
    );
  }
  return "";
}
