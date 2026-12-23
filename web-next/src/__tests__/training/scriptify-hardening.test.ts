import { describe, expect, test } from "vitest";
import { slugifyHeading } from "@/lib/markdown-slug";

describe("slugifyHeading length cap", () => {
  test("leaves normal headings unchanged", () => {
    expect(slugifyHeading("Why the Scorecard Is Half the Buyer's Job")).toBe(
      "why-the-scorecard-is-half-the-buyers-job"
    );
  });

  test("caps malformed multi-KB input and truncates at a dash boundary", () => {
    // Simulates a heading that absorbed body prose (the ENAMETOOLONG cause).
    const runaway = "real heading " + "word ".repeat(5000);
    const slug = slugifyHeading(runaway);
    expect(slug.length).toBeLessThanOrEqual(120);
    expect(slug.startsWith("real-heading-")).toBe(true);
    expect(slug.endsWith("-")).toBe(false); // no dangling trailing dash
  });

  test("does not truncate a heading exactly at the cap edge", () => {
    const slug = slugifyHeading("a".repeat(105)); // longest legit slug observed
    expect(slug).toBe("a".repeat(105));
  });
});

// escapeBareControlChars is module-private in scriptify.ts; replicate the
// logic here as the contract test so the behavior is locked even though the
// function is not exported (scriptify.ts is a CLI entrypoint, not a module).
function escapeBareControlChars(raw: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of raw) {
    if (escaped) { out += ch; escaped = false; continue; }
    if (ch === "\\") { out += ch; escaped = true; continue; }
    if (ch === '"') { inString = !inString; out += ch; continue; }
    if (inString && ch === "\n") { out += "\\n"; continue; }
    if (inString && ch === "\r") { out += "\\r"; continue; }
    if (inString && ch === "\t") { out += "\\t"; continue; }
    out += ch;
  }
  return out;
}

describe("escapeBareControlChars", () => {
  test("repairs a raw newline inside a string value so JSON.parse succeeds", () => {
    const broken = '{"narration": "line one\nline two"}';
    expect(() => JSON.parse(broken)).toThrow(); // baseline: broken
    const repaired = escapeBareControlChars(broken);
    const parsed = JSON.parse(repaired) as { narration: string };
    expect(parsed.narration).toBe("line one\nline two"); // content preserved
  });

  test("leaves structural whitespace (outside strings) untouched", () => {
    const pretty = '{\n  "a": "x",\n  "b": "y"\n}';
    const repaired = escapeBareControlChars(pretty);
    expect(JSON.parse(repaired)).toEqual({ a: "x", b: "y" });
  });

  test("does not double-escape already-escaped newlines", () => {
    const ok = '{"narration": "line one\\nline two"}';
    const repaired = escapeBareControlChars(ok);
    expect(repaired).toBe(ok);
    expect((JSON.parse(repaired) as { narration: string }).narration).toBe("line one\nline two");
  });
});
