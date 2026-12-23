import type { Metadata } from "next";
import type { ReactElement } from "react";
import { StyleguideNav } from "./styleguide-nav";
import TypographySection from "./sections/typography-section";
import ButtonsSection from "./sections/buttons-section";
import InputsSection from "./sections/inputs-section";
import CardsSection from "./sections/cards-section";
import PillsBadgesSection from "./sections/pills-badges-section";
import LinkSection from "./sections/link-section";
import OverlaysSection from "./sections/overlays-section";
import DataSection from "./sections/data-section";
import ComboboxSection from "./sections/combobox-section";

export const metadata: Metadata = {
  title: "Styleguide",
  description: "Internal design-system reference for Landrace Ops.",
  robots: { index: false, follow: false },
};

export default function StyleguidePage(): ReactElement {
  return (
    <div className="flex gap-8 py-4">
      <StyleguideNav />
      <div className="flex-1 space-y-0">
        <header className="space-y-1 pb-8">
          <h1 className="text-3xl font-semibold text-text-primary">Styleguide</h1>
          <p className="max-w-2xl text-sm text-text-secondary">
            Internal reference for every primitive shipped in Phase 29. Private
            route (noindex); use for visual + a11y checks across all four themes.
          </p>
        </header>
        <TypographySection />
        <ButtonsSection />
        <InputsSection />
        <CardsSection />
        <PillsBadgesSection />
        <LinkSection />
        <OverlaysSection />
        <DataSection />
        <ComboboxSection />
      </div>
    </div>
  );
}
