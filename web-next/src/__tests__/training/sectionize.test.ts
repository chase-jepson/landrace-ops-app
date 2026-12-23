import { describe, it, expect } from "vitest";
import { sectionizeLessonMarkdown } from "../../../lib/training/sectionize";

describe("sectionizeLessonMarkdown", () => {
  it("returns one section per H2", () => {
    const md = `## First\nFirst body.\n\n## Second\nSecond body.\n\n## Third\nThird body.`;
    const out = sectionizeLessonMarkdown(md);
    expect(out).toHaveLength(3);
    expect(out.map((s) => s.heading)).toEqual(["First", "Second", "Third"]);
    expect(out[0].slug).toBe("first");
    expect(out[1].slug).toBe("second");
    expect(out[0].body).toContain("## First");
    expect(out[0].body).toContain("First body.");
  });

  it("captures pre-H2 text as an 'intro' section", () => {
    const md = `Opening paragraph with no heading.\n\n## First\nFirst body.`;
    const out = sectionizeLessonMarkdown(md);
    expect(out).toHaveLength(2);
    expect(out[0].heading).toBeNull();
    expect(out[0].slug).toBe("intro");
    expect(out[0].body).toContain("Opening paragraph");
    expect(out[1].heading).toBe("First");
  });

  it("indexes sections 1-based in source order", () => {
    const md = `## A\nbody\n\n## B\nbody\n\n## C\nbody`;
    const out = sectionizeLessonMarkdown(md);
    expect(out.map((s) => s.index)).toEqual([1, 2, 3]);
  });

  it("does not split on H2-looking lines inside a fenced code block", () => {
    const md = [
      "## Real Section",
      "Some prose.",
      "",
      "```",
      "## Not a section",
      "echo 'hi'",
      "```",
      "",
      "More prose."
    ].join("\n");
    const out = sectionizeLessonMarkdown(md);
    expect(out).toHaveLength(1);
    expect(out[0].heading).toBe("Real Section");
    expect(out[0].body).toContain("## Not a section");
  });

  it("handles tilde-fenced code blocks identically", () => {
    const md = [
      "## Real",
      "prose",
      "~~~",
      "## Inside",
      "~~~",
      "more prose"
    ].join("\n");
    const out = sectionizeLessonMarkdown(md);
    expect(out).toHaveLength(1);
    expect(out[0].heading).toBe("Real");
  });

  it("dedupes section slugs that collide", () => {
    const md = `## Overview\nA\n\n## Overview\nB\n\n## Overview\nC`;
    const out = sectionizeLessonMarkdown(md);
    expect(out.map((s) => s.slug)).toEqual(["overview", "overview-2", "overview-3"]);
  });

  it("ignores trailing whitespace and never produces empty sections", () => {
    const md = `## First\nbody\n\n   \n\n`;
    const out = sectionizeLessonMarkdown(md);
    expect(out).toHaveLength(1);
    expect(out[0].body.trim()).toContain("body");
  });

  it("returns empty array on empty input", () => {
    expect(sectionizeLessonMarkdown("")).toEqual([]);
    expect(sectionizeLessonMarkdown("   \n\n  \n")).toEqual([]);
  });

  it("ignores `###` and deeper headings, only H2 splits", () => {
    const md = `## Section\nintro\n\n### Subheading\nstuff\n\n#### Sub-sub\nmore`;
    const out = sectionizeLessonMarkdown(md);
    expect(out).toHaveLength(1);
    expect(out[0].body).toContain("### Subheading");
  });
});
