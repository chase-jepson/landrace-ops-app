import type { ReactElement } from "react";
import { Button } from "@/components/ui/button";

const importSample = `import { Button } from "@/components/ui/button";

<Button variant="primary" size="md">Save</Button>`;

const VARIANTS = ["primary", "ghost", "destructive", "page"] as const;
const SIZES = ["sm", "md", "lg"] as const;

export default function ButtonsSection(): ReactElement {
  return (
    <section
      id="sg-buttons"
      data-testid="section-buttons"
      className="space-y-4 border-b border-border py-8"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-text-primary">Buttons</h2>
        <p className="max-w-2xl text-sm text-text-secondary">
          Four variants (primary, ghost, destructive, page) × three sizes (sm,
          md, lg). Use <code className="font-mono text-xs">asChild</code> to
          render an anchor or other element with button styling.
        </p>
      </header>

      <div className="space-y-4">
        {VARIANTS.map((variant) => (
          <div key={variant} className="flex flex-wrap items-center gap-3">
            <span className="w-20 font-mono text-xs text-text-secondary">{variant}</span>
            {SIZES.map((size) => (
              <Button key={size} variant={variant} size={size}>
                {variant === "page" ? "2" : "Action"}
              </Button>
            ))}
            <Button variant={variant} size="md" disabled>
              Disabled
            </Button>
          </div>
        ))}
      </div>

      <pre className="overflow-x-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 font-mono text-xs">
        <code>{importSample}</code>
      </pre>
    </section>
  );
}
