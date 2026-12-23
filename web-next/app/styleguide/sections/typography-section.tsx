import type { ReactElement } from "react";

const importSample = `// Type scale comes from globals.css + Outfit/JetBrains Mono via next/font.
// Use semantic HTML + token classes (text-text-primary, font-mono, etc.), no
// typography primitive needed.`;

export default function TypographySection(): ReactElement {
  return (
    <section
      id="sg-typography"
      data-testid="section-typography"
      className="space-y-4 border-b border-border py-8"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-text-primary">Typography</h2>
        <p className="max-w-2xl text-sm text-text-secondary">
          Outfit for UI text, JetBrains Mono for code + keys. Semantic tags
          map to token-driven sizes; no typography primitive.
        </p>
      </header>

      <div className="space-y-3">
        <p className="text-4xl font-semibold text-text-primary">Display, 36/40 semibold</p>
        <h1 className="text-3xl font-semibold text-text-primary">H1, 30/36 semibold</h1>
        <h3 className="text-2xl font-semibold text-text-primary">H2, 24/32 semibold</h3>
        <h4 className="text-xl font-semibold text-text-primary">H3, 20/28 semibold</h4>
        <p className="text-base text-text-primary">Body, 16/24 regular. Used for prose and card body copy.</p>
        <p className="text-sm text-text-secondary">Secondary, 14/20 regular. Subheadings + helper text.</p>
        <p className="text-xs text-text-muted">Caption, 12/16 regular. Field hints + footer copy.</p>
        <p className="font-mono text-sm text-text-primary">Mono, JetBrains Mono. IDs, code, keyboard shortcuts.</p>
      </div>

      <pre className="overflow-x-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 font-mono text-xs">
        <code>{importSample}</code>
      </pre>
    </section>
  );
}
