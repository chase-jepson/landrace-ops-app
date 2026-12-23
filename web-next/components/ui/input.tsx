import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export const inputVariants = cva(
  "w-full rounded-[var(--radius-input)] bg-bg-elevated text-text-primary placeholder:text-text-muted outline-none transition focus:shadow-[0_0_0_3px_var(--mint-dim)] disabled:opacity-50 disabled:pointer-events-none",
  {
    variants: {
      variant: {
        // Phase 3.6 a11y C-5: input borders use border-strong (3:1+ vs bg) so
        // a sighted keyboard user can see where the field begins/ends.
        default: "border border-border-strong focus:border-mint-glow",
        error:   "border border-destructive focus:border-destructive focus:shadow-[0_0_0_3px_var(--destructive-glow)]"
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-10 px-4 text-sm",
        lg: "h-11 px-4 text-base"
      }
    },
    defaultVariants: { variant: "default", size: "md" }
  }
);

export interface InputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size">,
    VariantProps<typeof inputVariants> {
  leadingIcon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, variant, size, leadingIcon, ...props }, ref) => {
    if (leadingIcon) {
      return (
        <div className="relative w-full">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted [&>svg]:h-[18px] [&>svg]:w-[18px]"
          >
            {leadingIcon}
          </span>
          <input
            ref={ref}
            className={cn(inputVariants({ variant, size }), "pl-11", className)}
            {...props}
          />
        </div>
      );
    }
    return (
      <input
        ref={ref}
        className={cn(inputVariants({ variant, size }), className)}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";
