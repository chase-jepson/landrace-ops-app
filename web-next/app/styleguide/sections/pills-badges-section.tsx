import type { ReactElement } from "react";
import { Pill } from "@/components/ui/pill";
import { Badge } from "@/components/ui/badge";

const importSample = `import { Pill } from "@/components/ui/pill";
import { Badge } from "@/components/ui/badge";

<Pill>All</Pill>
<Pill active>Indica</Pill>

<Badge variant="classification" data-classification="indica">Indica</Badge>`;

export default function PillsBadgesSection(): ReactElement {
  return (
    <section
      id="sg-pills-badges"
      data-testid="section-pills-badges"
      className="space-y-4 border-b border-border py-8"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-text-primary">Pills + Badges</h2>
        <p className="max-w-2xl text-sm text-text-secondary">
          <code className="font-mono text-xs">Pill</code> is a filter chip
          (button by default). <code className="font-mono text-xs">Badge</code> has
          5 variants; the <code className="font-mono text-xs">classification</code>{" "}
          variant reads <code className="font-mono text-xs">data-classification</code>{" "}
          to swap to per-theme --indica/--sativa/--hybrid tokens.
        </p>
      </header>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-20 font-mono text-xs text-text-secondary">pill</span>
          <Pill>All</Pill>
          <Pill>Flower</Pill>
          <Pill active>Indica</Pill>
          <Pill active>Sativa</Pill>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="w-20 font-mono text-xs text-text-secondary">badge</span>
          <Badge variant="default">Default</Badge>
          <Badge variant="mint">Live</Badge>
          <Badge variant="destructive">Blocked</Badge>
          <Badge variant="warning">Review</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="w-20 font-mono text-xs text-text-secondary">class.</span>
          <Badge variant="classification" data-classification="indica">Indica</Badge>
          <Badge variant="classification" data-classification="sativa">Sativa</Badge>
          <Badge variant="classification" data-classification="hybrid">Hybrid</Badge>
        </div>
      </div>

      <pre className="overflow-x-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 font-mono text-xs">
        <code>{importSample}</code>
      </pre>
    </section>
  );
}
