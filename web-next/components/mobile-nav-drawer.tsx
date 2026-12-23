"use client";

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";

/**
 * Phase 29.1-07 (Gate 1 issue 4): client-side wrapper that controls the
 * mobile nav drawer's open state and closes it AFTER the route transitions,
 * not synchronously on link tap.
 *
 * Before: each nav <Link> was wrapped in <DrawerClose> which called
 * onOpenChange(false) before navigation. Users saw the drawer animate
 * closed over the old page for ~500ms before the new route rendered.
 *
 * After: links navigate natively; this component watches usePathname()
 * and fires setOpen(false) when the path changes. The drawer animates
 * closed over the NEW page, not the old one, no flash of empty scrim.
 */
export function MobileNavDrawer({ children }: { children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const prevPathname = useRef(pathname);

  useEffect(() => {
    if (prevPathname.current !== pathname && open) {
      setOpen(false);
    }
    prevPathname.current = pathname;
  }, [pathname, open]);

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      {children}
    </Drawer>
  );
}
