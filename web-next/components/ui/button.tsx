import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-[var(--radius-input)] font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary:     "border border-mint-glow text-mint hover:bg-mint-soft hover:shadow-[var(--shadow-button)]",
        // Phase 3.6 a11y C-5: interactive borders use border-strong (3:1+ vs bg)
        // so sighted keyboard users can locate the control. border-active stays
        // on hover as a slightly stronger emphasis.
        ghost:       "bg-bg-elevated border border-border-strong text-text-secondary hover:border-border-active hover:text-text-primary hover:bg-surface-1",
        destructive: "border border-destructive/30 text-destructive hover:bg-destructive/10",
        page:        "bg-bg-elevated border border-border-strong text-text-secondary font-mono hover:border-border-active data-[active=true]:bg-mint data-[active=true]:text-bg-base data-[active=true]:border-mint"
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-9 px-4 text-sm",
        lg: "h-11 px-6 text-base"
      }
    },
    defaultVariants: { variant: "ghost", size: "md" }
  }
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
