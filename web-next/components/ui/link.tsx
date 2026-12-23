import NextLink, { type LinkProps as NextLinkProps } from "next/link";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type AnchorHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export const linkVariants = cva(
  "transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow rounded-sm",
  {
    variants: {
      variant: {
        default: "text-text-primary hover:text-mint",
        muted:   "text-text-secondary hover:text-text-primary",
        inline:  "text-text-primary underline underline-offset-4 decoration-mint hover:text-mint hover:decoration-mint"
      }
    },
    defaultVariants: { variant: "default" }
  }
);

type AnchorPropsWithoutHref = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">;

export interface LinkProps
  extends AnchorPropsWithoutHref,
    VariantProps<typeof linkVariants> {
  href?: NextLinkProps["href"];
  prefetch?: NextLinkProps["prefetch"];
  asChild?: boolean;
  external?: boolean;
  children?: ReactNode;
}

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(
  ({ className, variant, asChild = false, external, href, prefetch, children, ...props }, ref) => {
    const classes = cn(linkVariants({ variant }), className);

    if (asChild) {
      return (
        <Slot ref={ref} className={classes} {...props}>
          {children}
        </Slot>
      );
    }

    if (external) {
      return (
        <a
          ref={ref}
          href={typeof href === "string" ? href : undefined}
          target="_blank"
          rel="noopener noreferrer"
          className={classes}
          {...props}
        >
          {children}
        </a>
      );
    }

    return (
      <NextLink
        ref={ref}
        href={href ?? "#"}
        prefetch={prefetch}
        className={classes}
        {...props}
      >
        {children}
      </NextLink>
    );
  }
);
Link.displayName = "Link";
