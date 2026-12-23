import { describe, it, expect } from "vitest";

// Local copy of the private helpers in components/MarkdownView.tsx, keep
// in lock-step with that file.

function rewritePlainMdRefs(md: string, titles: Record<string, string>): string {
  const codeFenceParts = md.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/);
  const PROSE = /(?<![`\[\]()/\w-])([a-z][a-z0-9_-]+)\.md(#[a-z0-9-]+)?(?![`\[\]()/\w-])/g;
  const INLINE = /(`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\))/g;

  for (let i = 0; i < codeFenceParts.length; i++) {
    if (i % 2 === 1) continue;
    const inlineParts = codeFenceParts[i].split(INLINE);
    for (let j = 0; j < inlineParts.length; j++) {
      if (j % 2 === 1) continue;
      inlineParts[j] = inlineParts[j].replace(
        PROSE,
        (match, slug: string, hash?: string) => {
          const title = titles[slug];
          if (!title) return match;
          return `[${title}](/operations-academy/reference-library/${slug}${hash ?? ""})`;
        }
      );
    }
    codeFenceParts[i] = inlineParts.join("");
  }
  return codeFenceParts.join("");
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

const TITLES = {
  legality: "Cannabis Legality by State",
  accounting: "Cannabis Accounting Mechanics",
  "280e": "Section 280E: Cannabis Federal Tax Treatment",
  "customer-personas": "Cannabis Customer Personas"
};

describe("rewritePlainMdRefs", () => {
  it("rewrites a bare prose reference", () => {
    const input = "For state status see legality.md for details.";
    const out = rewritePlainMdRefs(input, TITLES);
    expect(out).toBe(
      "For state status see [Cannabis Legality by State](/operations-academy/reference-library/legality) for details."
    );
  });

  it("preserves a #fragment in a bare prose reference", () => {
    const input = "See accounting.md#cannabis-tax-calendar for the calendar.";
    const out = rewritePlainMdRefs(input, TITLES);
    expect(out).toBe(
      "See [Cannabis Accounting Mechanics](/operations-academy/reference-library/accounting#cannabis-tax-calendar) for the calendar."
    );
  });

  it("leaves an existing markdown link untouched", () => {
    const input = "See [customer-personas](customer-personas.md) for details.";
    const out = rewritePlainMdRefs(input, TITLES);
    expect(out).toBe("See [customer-personas](customer-personas.md) for details.");
  });

  it("leaves a link label containing a .md filename untouched", () => {
    const input = "see [references/accounting.md §Cannabis Tax Calendar](accounting.md).";
    const out = rewritePlainMdRefs(input, TITLES);
    expect(out).toBe(
      "see [references/accounting.md §Cannabis Tax Calendar](accounting.md)."
    );
  });

  it("does not touch backtick code spans", () => {
    const input = "The file is `legality.md` on disk.";
    const out = rewritePlainMdRefs(input, TITLES);
    expect(out).toBe("The file is `legality.md` on disk.");
  });

  it("does not touch fenced code blocks", () => {
    const input = "Some prose.\n\n```\nlegality.md inside code\n```\n\nMore prose legality.md here.";
    const out = rewritePlainMdRefs(input, TITLES);
    expect(out).toContain("```\nlegality.md inside code\n```");
    expect(out).toContain(
      "More prose [Cannabis Legality by State](/operations-academy/reference-library/legality) here."
    );
  });

  it("skips unknown slugs (render as plain text downstream)", () => {
    const input = "See something-unknown.md for details.";
    const out = rewritePlainMdRefs(input, TITLES);
    expect(out).toBe("See something-unknown.md for details.");
  });

  it("handles multiple bare refs in the same paragraph", () => {
    const input = "See legality.md and accounting.md for details.";
    const out = rewritePlainMdRefs(input, TITLES);
    expect(out).toBe(
      "See [Cannabis Legality by State](/operations-academy/reference-library/legality) and [Cannabis Accounting Mechanics](/operations-academy/reference-library/accounting) for details."
    );
  });
});

describe("slugifyHeading", () => {
  it("lowercases + joins words with hyphens", () => {
    expect(slugifyHeading("Cannabis Tax Calendar")).toBe("cannabis-tax-calendar");
  });

  it("strips punctuation", () => {
    expect(slugifyHeading("Section 280E: Federal Tax")).toBe("section-280e-federal-tax");
  });

  it("collapses consecutive whitespace", () => {
    expect(slugifyHeading("Part  8:   Retention   Economics")).toBe("part-8-retention-economics");
  });

  it("expands ampersands to 'and'", () => {
    expect(slugifyHeading("Receiving & Quality Control")).toBe("receiving-and-quality-control");
  });
});
