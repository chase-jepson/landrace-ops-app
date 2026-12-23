"use client";

import type { ReactNode, ReactElement } from "react";
import { useSearchParams } from "next/navigation";
import { FilterPills } from "@/components/FilterPills";
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerBody,
} from "@/components/ui/drawer";
import { FilterPill } from "@/components/ui/filter-pill";
import { countCatalogFilters } from "@/lib/filter-utils";

interface FilterPillsResponsiveProps {
  toggle?: ReactNode;
}

/**
 * Phase 29.1 (MOB-05/06): desktop renders the existing `<FilterPills />`
 * inline at md+; below md we collapse it behind a `Filters` trigger that
 * opens a bottom Drawer containing the SAME `<FilterPills />` child.
 *
 * D-06 bottom anchor · D-08 chips inside sheet only · D-09 live-apply
 * (no Apply button, FilterPills already mutates URL params on every
 * change, so both branches share that behavior verbatim).
 */
export function FilterPillsResponsive({
  toggle,
}: FilterPillsResponsiveProps): ReactElement {
  const searchParams = useSearchParams();
  const activeCount = countCatalogFilters(searchParams);

  return (
    <>
      {/* Desktop: inline pill row (byte-identical to today). */}
      <div className="hidden md:block">
        <FilterPills toggle={toggle} />
      </div>

      {/* Mobile: optional toggle stays outside the sheet (e.g. view toggle
          is operationally critical and must remain tap-reachable without
          opening Filters), then the Filters trigger. */}
      <div className="flex items-center gap-2 md:hidden">
        {toggle}
        <Drawer>
          <DrawerTrigger asChild>
            <FilterPill
              label="Filters"
              count={activeCount > 0 ? activeCount : undefined}
              aria-label={
                activeCount > 0
                  ? `Open filters, ${activeCount} active`
                  : "Open filters"
              }
              className="!h-11"
            />
          </DrawerTrigger>
          <DrawerContent side="bottom">
            <DrawerHeader>
              <DrawerTitle>Filters</DrawerTitle>
            </DrawerHeader>
            <DrawerBody>
              {/* Plan 29.1-08 (Gate 1 re-walk issue 2): tell each pill's
                  Popover.Content to raise above the Drawer's --z-modal
                  stack. Desktop branch above leaves this off. */}
              <FilterPills insideModal />
            </DrawerBody>
          </DrawerContent>
        </Drawer>
      </div>
    </>
  );
}
