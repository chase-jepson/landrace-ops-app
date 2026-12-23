/**
 * Slugify markdown heading text to a stable, URL-safe id.
 * Server-safe pure helper, no React imports, so it can be called from
 * server components (e.g. `lib/training/sectionize.ts`) and from the
 * client-side MarkdownView renderer alike.
 *
 * Behavior matches the well-known GitHub / remark-slug convention:
 * lowercase, strip diacritics, replace `&` with `and`, strip non-alphanum,
 * collapse runs of whitespace and dashes.
 *
 * Output is capped at MAX_SLUG_LEN. Legitimate headings slugify well under
 * this; the cap is a guardrail against malformed input (e.g. a heading that
 * accidentally absorbed body prose when newline-munged markdown defeats H2
 * detection upstream), which otherwise produces multi-KB slugs that overflow
 * filesystem name limits (ENAMETOOLONG) when used as slide-image filenames.
 */
const MAX_SLUG_LEN = 120;

export function slugifyHeading(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
  if (slug.length <= MAX_SLUG_LEN) return slug;
  // Truncate at the last dash boundary within the cap so we don't leave a
  // dangling partial word, then strip any trailing dash.
  const cut = slug.slice(0, MAX_SLUG_LEN);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash > 0 ? cut.slice(0, lastDash) : cut).replace(/-+$/, "");
}
