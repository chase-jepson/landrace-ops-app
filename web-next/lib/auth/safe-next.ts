// Open-redirect guard for post-auth "return to where you were" (#345).
//
// A `next` value is only safe if it is a same-origin RELATIVE path: it must
// start with a single "/" and must NOT start with "//" or "/\" (protocol-
// relative URLs that browsers treat as absolute, e.g. "//evil.com"). Anything
// else (absolute URLs, missing value, junk) falls back to null so the caller
// uses its default landing.
//
// Mirrors the inline leading-slash check the auth callback already used
// (T-30-04-01); centralised so signup / signin / the callback all agree.

export function safeNext(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/")) return null;
  // Reject protocol-relative ("//host") and backslash tricks ("/\\host").
  if (raw.startsWith("//") || raw.startsWith("/\\")) return null;
  return raw;
}

// Append a validated `next` to a path as a query param. No-op when next is
// unsafe/absent, so callers can pass it through unconditionally.
export function withNext(path: string, next: string | null | undefined): string {
  const safe = safeNext(next);
  if (!safe) return path;
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}next=${encodeURIComponent(safe)}`;
}
