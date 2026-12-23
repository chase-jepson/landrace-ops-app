import type { ReactElement } from "react";
import { Search } from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const importSample = `import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

<Field label="Email" htmlFor="email">
  <Input id="email" name="email" type="email" />
</Field>`;

export default function InputsSection(): ReactElement {
  return (
    <section
      id="sg-inputs"
      data-testid="section-inputs"
      className="space-y-4 border-b border-border py-8"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-text-primary">Inputs + Field</h2>
        <p className="max-w-2xl text-sm text-text-secondary">
          <code className="font-mono text-xs">Input</code> covers default +
          error variants with an optional <code className="font-mono text-xs">leadingIcon</code>.
          <code className="font-mono text-xs"> Field</code> wires label +
          helper/error + aria-describedby automatically via cloneElement.
        </p>
      </header>

      <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <Field label="Email" htmlFor="sg-email">
          <Input id="sg-email" name="sg-email" type="email" placeholder="you@company.com" />
        </Field>
        <Field label="Email (error)" htmlFor="sg-email-error" error="Enter a valid email">
          <Input
            id="sg-email-error"
            name="sg-email-error"
            type="email"
            variant="error"
            defaultValue="not-an-email"
          />
        </Field>
        <Field label="Search" htmlFor="sg-search" helper="Matches brand, category, or strain">
          <Input
            id="sg-search"
            name="sg-search"
            type="search"
            placeholder="Search catalog…"
            leadingIcon={<Search aria-hidden="true" />}
          />
        </Field>
        <Field label="Disabled" htmlFor="sg-disabled">
          <Input id="sg-disabled" name="sg-disabled" defaultValue="Read-only" disabled />
        </Field>
      </div>

      <pre className="overflow-x-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 font-mono text-xs">
        <code>{importSample}</code>
      </pre>
    </section>
  );
}
