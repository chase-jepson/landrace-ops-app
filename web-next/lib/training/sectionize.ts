/**
 * Split a lesson's body_md into top-level sections at every H2 (`## ...`).
 *
 * Lesson authoring contract (Phase 30):
 *   - No H1 in body_md (the page renders the lesson title separately)
 *   - H2 marks each major teaching section (typically 8-15 per lesson)
 *   - The text BEFORE the first H2, if any, becomes the lesson "intro"
 *
 * The sectionizer is fenced-code-aware: a line that looks like `## ...`
 * inside a triple-backtick or tilde fence is NOT a section break.
 *
 * Output is stable, deterministic, and safe to use as URL state, section
 * slugs are derived from the H2 text via slugifyHeading() and de-duplicated
 * by appending `-2`, `-3`, ... suffixes when collisions occur.
 */

import { slugifyHeading } from "@/lib/markdown-slug";

export interface LessonSection {
  /** 1-indexed section position within the lesson. */
  index: number;
  /** Visible section heading (text content of the H2). null for the intro. */
  heading: string | null;
  /** URL-safe slug for the section. "intro" for the optional pre-H2 block. */
  slug: string;
  /** Markdown for this section, INCLUDING its `## heading` line. */
  body: string;
}

/**
 * Walk the source line by line, opening a new section every time we see
 * a top-level (non-fenced) H2. The heading line itself stays in the body
 * so that the markdown renderer can process it (and so headings retain
 * their stable DOM id for in-page anchors).
 */
export function sectionizeLessonMarkdown(md: string): LessonSection[] {
  const lines = md.split(/\r?\n/);
  const sections: LessonSection[] = [];

  let inFence = false;
  let fenceMarker: string | null = null;
  let currentLines: string[] = [];
  let currentHeading: string | null = null;

  const flush = () => {
    const body = currentLines.join("\n").trim();
    if (body.length === 0 && currentHeading === null) return;
    sections.push({
      index: 0, // assigned after final pass
      heading: currentHeading,
      slug: "", // assigned after final pass
      body
    });
  };

  for (const line of lines) {
    // Fence tracking, open or close a triple-backtick / tilde block.
    const fenceMatch = line.match(/^(```|~~~)/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceMarker = marker;
      } else if (marker === fenceMarker) {
        inFence = false;
        fenceMarker = null;
      }
      currentLines.push(line);
      continue;
    }

    // Section break: a line starting with "## " at the top level.
    if (!inFence && /^##\s+\S/.test(line)) {
      flush();
      currentLines = [line];
      currentHeading = line.replace(/^##\s+/, "").trim();
      continue;
    }

    currentLines.push(line);
  }
  flush();

  // Drop a trailing empty section that can show up if the source ends
  // mid-fence or with whitespace.
  while (sections.length > 0 && sections[sections.length - 1].body.length === 0) {
    sections.pop();
  }

  // Assign indexes + dedup slugs.
  const used = new Map<string, number>();
  return sections.map((s, i) => {
    const baseSlug = s.heading ? slugifyHeading(s.heading) : "intro";
    const dupCount = used.get(baseSlug) ?? 0;
    used.set(baseSlug, dupCount + 1);
    const slug = dupCount === 0 ? baseSlug : `${baseSlug}-${dupCount + 1}`;
    return { ...s, index: i + 1, slug };
  });
}
