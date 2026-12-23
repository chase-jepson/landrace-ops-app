"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";

// Phase 29.1 D-02: One Drawer primitive, three anchors via CVA.
// Default side="right" preserves the Plan 29-13 ProductDetailDrawer with zero consumer changes.

const drawerContentVariants = cva(
  "fixed z-[var(--z-modal)] flex flex-col bg-bg-elevated text-text-primary shadow-[var(--shadow-hover)] " +
    "data-[state=open]:animate-in data-[state=closed]:animate-out " +
    "data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0",
  {
    variants: {
      side: {
        right:
          "inset-y-0 right-0 w-full max-w-xl border-l border-border " +
          "data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right",
        left:
          "inset-y-0 left-0 w-full max-w-xs border-r border-border " +
          "data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left",
        bottom:
          "inset-x-0 bottom-0 max-h-[85vh] w-full rounded-t-[var(--radius-card)] border-t border-border " +
          "data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom",
      },
    },
    defaultVariants: { side: "right" },
  }
);

export const Drawer = Dialog.Root;
export const DrawerTrigger = Dialog.Trigger;
export const DrawerClose = Dialog.Close;

interface DrawerContentProps
  extends ComponentPropsWithoutRef<typeof Dialog.Content>,
    VariantProps<typeof drawerContentVariants> {
  showClose?: boolean;
}

export const DrawerContent = forwardRef<ElementRef<typeof Dialog.Content>, DrawerContentProps>(
  ({ className, children, showClose = true, side, ...props }, ref) => (
    <Dialog.Portal>
      <Dialog.Overlay
        className="fixed inset-0 z-[var(--z-modal-backdrop)] bg-black/50 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0"
      />
      <Dialog.Content
        ref={ref}
        className={cn(drawerContentVariants({ side }), className)}
        {...props}
      >
        {children}
        {showClose ? (
          <Dialog.Close
            aria-label="Close"
            className="absolute right-4 top-4 inline-flex h-11 w-11 items-center justify-center rounded-sm text-text-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Dialog.Close>
        ) : null}
      </Dialog.Content>
    </Dialog.Portal>
  )
);
DrawerContent.displayName = "DrawerContent";

export function DrawerHeader({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-1 border-b border-border px-6 py-5", className)}>
      {children}
    </div>
  );
}

export const DrawerTitle = forwardRef<
  ElementRef<typeof Dialog.Title>,
  ComponentPropsWithoutRef<typeof Dialog.Title>
>(({ className, ...props }, ref) => (
  <Dialog.Title
    ref={ref}
    className={cn("text-lg font-semibold text-text-primary", className)}
    {...props}
  />
));
DrawerTitle.displayName = "DrawerTitle";

export const DrawerDescription = forwardRef<
  ElementRef<typeof Dialog.Description>,
  ComponentPropsWithoutRef<typeof Dialog.Description>
>(({ className, ...props }, ref) => (
  <Dialog.Description
    ref={ref}
    className={cn("text-sm text-text-secondary", className)}
    {...props}
  />
));
DrawerDescription.displayName = "DrawerDescription";

export function DrawerBody({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex-1 overflow-y-auto px-6 py-5", className)}>
      {children}
    </div>
  );
}
