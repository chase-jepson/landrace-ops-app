"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import type { ReactElement, ReactNode } from "react";
import { slugifyHeading } from "@/lib/markdown-slug";

interface MarkdownViewProps {
  markdown: string;
  /** Map of guide slug -> title. When provided, inline `.md` links are
   *  rewritten so the visible text becomes the guide title and the href
   *  points at /operations-academy/<slug>. Plan 29-14 v3. */
  guideTitlesBySlug?: Record<string, string>;
  /** When true, the first H1 at the top of the markdown is removed, the
   *  AppShell topbar or parent page already owns the title. */
  stripLeadingH1?: boolean;
}

/** Parse a raw ref like `foo.md#section-2`, `./foo.md`, `/references/foo.md`
 *  into a {slug, hash} pair. Returns null when the ref doesn't look like
 *  a guide reference.
 */
function refToSlugHash(ref: string): { slug: string; hash: string } | null {
  if (!ref) return null;
  if (/^(https?:)?\/\//.test(ref)) return null;
  if (ref.startsWith("#")) return null;
  // Split off fragment
  const [path, ...hashParts] = ref.split("#");
  const hash = hashParts.length > 0 ? "#" + hashParts.join("#") : "";
  // Strip leading `./` `../` and any subdirectory.
  const cleaned = path.replace(/^\.\.?\//, "").replace(/.*\//, "");
  const m = cleaned.match(/^([a-z0-9-]+)(?:\.md)?$/i);
  if (!m) return null;
  return { slug: m[1].toLowerCase(), hash };
}

function stripLeadingH1(md: string): string {
  const lines = md.split(/\r?\n/);
  let i = 0;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (i < lines.length && /^#\s+/.test(lines[i])) {
    lines.splice(i, 1);
    if (i < lines.length && lines[i].trim() === "") lines.splice(i, 1);
  }
  return lines.join("\n");
}

// slugifyHeading lives in @/lib/markdown-slug so it can be called from
// server components (the lesson sectionizer) as well as this client renderer.
// Import directly from @/lib/markdown-slug; the back-compat re-export was
// removed 2026-05-03 (no callers).

function extractText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (typeof node === "object" && "props" in (node as object)) {
    return extractText((node as { props: { children?: ReactNode } }).props.children);
  }
  return "";
}

/** Rewrite bare-text references like "see legality.md for …" into
 *  markdown links `[Title](/operations-academy/legality)` so they flow
 *  through the existing <a> handler. Plan 29-13. Unknown slugs stay
 *  untouched (will render as plain prose).
 */
function rewritePlainMdRefs(md: string, titles: Record<string, string>): string {
  const codeFenceParts = md.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/);
  // Bare prose reference, now also captures optional #fragment.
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

function renderGuideLink(
  slug: string,
  hash: string,
  title: string,
  children: ReactNode
): ReactElement {
  return (
    <a
      href={`/operations-academy/reference-library/${slug}${hash}`}
      className="text-mint underline-offset-2 hover:underline"
    >
      {title ?? children}
    </a>
  );
}

function makeHeading(level: 1 | 2 | 3 | 4 | 5 | 6) {
  return function Heading({ children, ...rest }: { children?: ReactNode }) {
    const text = extractText(children);
    const id = slugifyHeading(text);
    const Tag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
    return (
      <Tag id={id} {...rest}>
        {children}
      </Tag>
    );
  };
}

export function MarkdownView({
  markdown,
  guideTitlesBySlug,
  stripLeadingH1: doStripH1 = false
}: MarkdownViewProps): ReactElement {
  let source = doStripH1 ? stripLeadingH1(markdown) : markdown;
  if (guideTitlesBySlug) {
    source = rewritePlainMdRefs(source, guideTitlesBySlug);
  }

  return (
    <div className="prose-tokens max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          h1: makeHeading(1),
          h2: makeHeading(2),
          h3: makeHeading(3),
          h4: makeHeading(4),
          h5: makeHeading(5),
          h6: makeHeading(6),
          a: ({ href, children, ...rest }) => {
            // Pure anchor (#section-id), keep as in-page jump.
            if (href && href.startsWith("#")) {
              return (
                <a
                  {...rest}
                  href={href}
                  className="text-mint underline-offset-2 hover:underline"
                >
                  {children}
                </a>
              );
            }
            const parsed = href ? refToSlugHash(href) : null;
            if (parsed && guideTitlesBySlug && guideTitlesBySlug[parsed.slug]) {
              return renderGuideLink(
                parsed.slug,
                parsed.hash,
                guideTitlesBySlug[parsed.slug],
                children
              );
            }
            // Unknown .md ref (file doesn't exist as a published guide):
            // drop the link entirely and render the label as plain prose.
            if (parsed) {
              return <>{children}</>;
            }
            return (
              <a
                {...rest}
                href={href}
                className="text-mint underline-offset-2 hover:underline"
              >
                {children}
              </a>
            );
          },
          code: ({ children, className, ...rest }) => {
            const raw = Array.isArray(children) ? children.join("") : String(children ?? "");
            if (!className && guideTitlesBySlug) {
              const parsed = refToSlugHash(raw);
              if (parsed && guideTitlesBySlug[parsed.slug]) {
                return renderGuideLink(
                  parsed.slug,
                  parsed.hash,
                  guideTitlesBySlug[parsed.slug],
                  raw
                );
              }
              // Code span that looks like an unknown .md ref, render as
              // plain text rather than a dead link.
              if (parsed) {
                return <>{raw}</>;
              }
            }
            return (
              <code {...rest} className={className}>
                {children}
              </code>
            );
          }
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
