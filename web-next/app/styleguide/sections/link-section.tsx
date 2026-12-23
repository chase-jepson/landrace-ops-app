import type { ReactElement } from "react";
import { Link } from "@/components/ui/link";

const importSample = `import { Link } from "@/components/ui/link";

<Link href="/curated-catalog">Internal</Link>
<Link href="https://example.com" external>External</Link>
<Link href="/strains" variant="muted">Muted</Link>
<Link href="/signup" variant="inline">Inline (in prose)</Link>`;

export default function LinkSection(): ReactElement {
  return (
    <section
      id="sg-link"
      data-testid="section-link"
      className="space-y-4 border-b border-border py-8"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-text-primary">Link</h2>
        <p className="max-w-2xl text-sm text-text-secondary">
          Wraps <code className="font-mono text-xs">next/link</code>. Pass{" "}
          <code className="font-mono text-xs">external</code> for off-site URLs
          (renders <code className="font-mono text-xs">target=&quot;_blank&quot;</code>{" "}
          + <code className="font-mono text-xs">rel=&quot;noopener noreferrer&quot;</code>).
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-4">
        <Link href="/curated-catalog" variant="default">Internal link</Link>
        <Link href="https://example.com" external>External link ↗</Link>
        <Link href="/strains" variant="muted">Muted link</Link>
        <Link href="/signup" variant="inline">Inline link</Link>
      </div>
      <p className="text-sm text-text-secondary">
        Use <code className="font-mono text-xs">variant=&quot;inline&quot;</code>{" "}
        for prose links, the underline satisfies WCAG 1.4.1 when the link sits
        next to <code className="font-mono text-xs">text-text-secondary</code>{" "}
        body copy.
      </p>

      <pre className="overflow-x-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 font-mono text-xs">
        <code>{importSample}</code>
      </pre>
    </section>
  );
}
