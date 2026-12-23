import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export const cardVariants = cva(
  "rounded-[var(--radius-card)] border border-border bg-bg-elevated text-text-primary transition",
  {
    variants: {
      variant: {
        default: "shadow-[var(--shadow-card)] p-7",
        hover:
          "p-[18px_20px] cursor-pointer hover:-translate-y-0.5 hover:border-border-active hover:shadow-[var(--shadow-hover)]"
      }
    },
    defaultVariants: { variant: "default" }
  }
);

export interface CardProps
  extends HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof cardVariants> {
  asChild?: boolean;
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "div";
    return (
      <Comp
        ref={ref}
        className={cn(cardVariants({ variant }), className)}
        {...props}
      />
    );
  }
);
Card.displayName = "Card";
