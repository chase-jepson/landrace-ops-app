"use client";

import { useState, type ReactElement } from "react";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";

const FRUITS: ComboboxOption[] = [
  { value: "apple", label: "Apple" },
  { value: "banana", label: "Banana" },
  { value: "cherry", label: "Cherry" },
  { value: "date", label: "Date" },
  { value: "elderberry", label: "Elderberry" },
  { value: "fig", label: "Fig" },
];

const importSample = `import { Combobox } from "@/components/ui/combobox";

<Combobox
  options={fruits}
  value={value}
  onChange={setValue}
  placeholder="Select a fruit…"
/>`;

export default function ComboboxSection(): ReactElement {
  const [value, setValue] = useState<string | null>(null);

  return (
    <section
      id="sg-combobox"
      data-testid="section-combobox"
      className="space-y-4 border-b border-border py-8"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-text-primary">Combobox</h2>
        <p className="max-w-2xl text-sm text-text-secondary">
          Composes cmdk + Popover. Supports static options or async{" "}
          <code className="font-mono text-xs">queryFn</code>. Use the{" "}
          <code className="font-mono text-xs">DispensaryCombobox</code> domain
          wrapper when the payload is dispensaries.
        </p>
      </header>

      <div className="max-w-sm">
        <Combobox
          options={FRUITS}
          value={value}
          onChange={setValue}
          placeholder="Select a fruit…"
        />
      </div>

      <p className="text-xs text-text-muted">
        Selected: <span className="font-mono">{value ?? "(none)"}</span>
      </p>

      <pre className="overflow-x-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 font-mono text-xs">
        <code>{importSample}</code>
      </pre>
    </section>
  );
}
