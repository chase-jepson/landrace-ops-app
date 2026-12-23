import type { ReactElement } from "react";

interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  description?: string;
  id?: string;
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  id
}: SectionHeaderProps): ReactElement {
  return (
    <header className="flex flex-col gap-1.5" id={id}>
      <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
        {eyebrow}
      </p>
      <h2 className="text-2xl font-semibold tracking-tight text-text-primary md:text-3xl">
        {title}
      </h2>
      {description && (
        <p className="max-w-2xl text-sm leading-relaxed text-text-secondary md:text-base">
          {description}
        </p>
      )}
    </header>
  );
}
