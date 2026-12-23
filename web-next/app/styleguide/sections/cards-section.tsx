import type { ReactElement } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

const importSample = `import { Card } from "@/components/ui/card";

<Card>Static surface</Card>
<Card variant="hover">Interactive tile</Card>`;

export default function CardsSection(): ReactElement {
  return (
    <section
      id="sg-cards"
      data-testid="section-cards"
      className="space-y-4 border-b border-border py-8"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-text-primary">Cards</h2>
        <p className="max-w-2xl text-sm text-text-secondary">
          Two variants: <code className="font-mono text-xs">default</code> (static surface) and{" "}
          <code className="font-mono text-xs">hover</code> (adds translate + shadow on hover for clickable tiles).
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <div className="space-y-2">
            <h3 className="text-lg font-semibold text-text-primary">Static card</h3>
            <p className="text-sm text-text-secondary">
              Use <code className="font-mono text-xs">variant=&quot;default&quot;</code> for sections
              that don&apos;t react to hover, profile blocks, details panels.
            </p>
            <Button variant="ghost" size="sm">Action</Button>
          </div>
        </Card>
        <Card variant="hover">
          <div className="space-y-2">
            <h3 className="text-lg font-semibold text-text-primary">Interactive tile</h3>
            <p className="text-sm text-text-secondary">
              Use <code className="font-mono text-xs">variant=&quot;hover&quot;</code> for clickable
              surfaces, hovering adds a subtle translate-y + shadow.
            </p>
            <Button variant="ghost" size="sm">Open</Button>
          </div>
        </Card>
      </div>

      <pre className="overflow-x-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 font-mono text-xs">
        <code>{importSample}</code>
      </pre>
    </section>
  );
}
