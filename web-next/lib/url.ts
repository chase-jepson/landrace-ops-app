/**
 * Shared URL helpers.
 *
 * Deduplicates the `qs()` builders that previously lived in `lib/api.ts` and
 * `lib/admin/client.ts` (review M-6 02-typescript). The two had subtly
 * different shapes — one prefixed `?`, one didn't, one supported arrays, the
 * other didn't — and the duplication was a recurring source of "why does
 * this client serialise booleans differently" confusion.
 *
 * The generic constraint `{ [K in keyof T]: QsValue }` lets named param
 * interfaces satisfy the bound without an index signature. Adding an
 * unsupported value type (e.g. `boolean`) at a callsite fails at the call,
 * not silently coerced via `as never`.
 */

export type QsValue = string | number | string[] | undefined | null;

/**
 * Serialise a record to a URL query string, omitting undefined/null/empty
 * values. Array values append the same key multiple times. The returned
 * string has NO leading `?` — callers prepend one (or omit entirely when the
 * result is empty).
 */
export function buildQuery<T extends { [K in keyof T]: QsValue }>(
  params: T,
): string {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null && v !== "",
  );
  if (entries.length === 0) return "";
  const u = new URLSearchParams();
  for (const [k, v] of entries) {
    if (Array.isArray(v)) {
      for (const item of v) u.append(k, String(item));
    } else {
      u.set(k, String(v));
    }
  }
  return u.toString();
}

/** Like buildQuery but returns "?" + body, or "" when empty. */
export function qsWithPrefix<T extends { [K in keyof T]: QsValue }>(
  params: T,
): string {
  const body = buildQuery(params);
  return body ? `?${body}` : "";
}
