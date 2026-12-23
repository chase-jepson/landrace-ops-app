import type { ReactElement } from "react";

interface SectionLink {
  id: string;
  label: string;
}

const SECTIONS: SectionLink[] = [
  { id: "typography", label: "Typography" },
  { id: "buttons", label: "Buttons" },
  { id: "inputs", label: "Inputs" },
  { id: "cards", label: "Cards" },
  { id: "pills-badges", label: "Pills & Badges" },
  { id: "link", label: "Link" },
  { id: "overlays", label: "Overlays" },
  { id: "data", label: "Data" },
  { id: "combobox", label: "Combobox" },
];

export function StyleguideNav(): ReactElement {
  return (
    <nav
      data-testid="styleguide-nav"
      aria-label="Styleguide sections"
      className="sticky top-4 hidden h-fit w-48 flex-col gap-1 text-sm md:flex"
    >
      {SECTIONS.map((s) => (
        <a
          key={s.id}
          href={`#sg-${s.id}`}
          className="rounded-[var(--radius-input)] px-2 py-1.5 text-text-secondary hover:bg-surface-1 hover:text-text-primary"
        >
          {s.label}
        </a>
      ))}
    </nav>
  );
}
