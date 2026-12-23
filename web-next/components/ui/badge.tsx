import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export const badgeVariants = cva(
  "inline-flex items-center rounded-[var(--radius-pill)] px-2 py-0.5 text-[11px] font-medium",
  {
    variants: {
      variant: {
        default: "font-mono bg-surface-1 text-text-muted",
        mint: "font-mono bg-mint-dim text-mint",
        destructive: "font-mono bg-destructive/10 text-destructive",
        warning: "font-mono bg-warning/10 text-warning",
        classification:
          "data-[classification=indica]:bg-indica/15 data-[classification=indica]:text-indica " +
          "data-[classification=sativa]:bg-sativa/15 data-[classification=sativa]:text-sativa " +
          "data-[classification=hybrid]:bg-hybrid/15 data-[classification=hybrid]:text-hybrid"
      }
    },
    defaultVariants: { variant: "default" }
  }
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  "data-classification"?: "indica" | "sativa" | "hybrid";
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant, ...props }, ref) => (
    <span
      ref={ref}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
);
Badge.displayName = "Badge";
