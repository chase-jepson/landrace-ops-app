import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export const pillVariants = cva(
  "inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] px-3.5 py-1.5 text-xs font-medium border transition select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow disabled:opacity-50 disabled:pointer-events-none",
  {
    variants: {
      active: {
        true: "bg-mint-soft border-mint-glow/20 text-mint",
        // Phase 3.6 a11y C-5: pill borders use border-strong (3:1+ vs bg).
        false:
          "bg-bg-elevated border-border-strong text-text-secondary hover:bg-surface-1 hover:border-border-active hover:text-text-primary"
      }
    },
    defaultVariants: { active: false }
  }
);

export interface PillProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type">,
    VariantProps<typeof pillVariants> {
  asChild?: boolean;
}

export const Pill = forwardRef<HTMLButtonElement, PillProps>(
  ({ className, active, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : "button"}
        className={cn(pillVariants({ active }), className)}
        {...props}
      />
    );
  }
);
Pill.displayName = "Pill";
