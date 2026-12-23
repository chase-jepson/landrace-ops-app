import {
  cloneElement,
  forwardRef,
  isValidElement,
  useId,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode
} from "react";
import { cn } from "@/lib/cn";

export interface FieldProps extends HTMLAttributes<HTMLDivElement> {
  label: ReactNode;
  htmlFor?: string;
  helper?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  children: ReactElement<{
    id?: string;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
    "aria-required"?: boolean;
    required?: boolean;
  }>;
}

export const Field = forwardRef<HTMLDivElement, FieldProps>(
  ({ label, htmlFor, helper, error, required, className, children, ...props }, ref) => {
    const generatedId = useId();
    const controlId = htmlFor ?? (isValidElement(children) ? children.props.id : undefined) ?? generatedId;
    const helperId = helper ? `${controlId}-helper` : undefined;
    const errorId = error ? `${controlId}-error` : undefined;
    const describedBy = [helperId, errorId].filter(Boolean).join(" ") || undefined;

    // Phase 3.6 a11y M-1: propagate aria-required (and the native `required`
    // attribute) to the cloned child so the visual `*` indicator is paired
    // with a programmatic announcement for screen readers (SC 3.3.2).
    const control = isValidElement(children)
      ? cloneElement(children, {
          id: controlId,
          "aria-invalid": error ? true : undefined,
          "aria-describedby": describedBy,
          ...(required ? { "aria-required": true, required: true } : {})
        })
      : children;

    return (
      <div ref={ref} className={cn("flex flex-col gap-1.5", className)} {...props}>
        <label
          htmlFor={controlId}
          className="text-xs font-medium text-text-secondary"
        >
          {label}
          {required ? <span aria-hidden="true" className="ml-0.5 text-destructive">*</span> : null}
        </label>
        {control}
        {helper && !error ? (
          <p id={helperId} className="text-xs text-text-muted">{helper}</p>
        ) : null}
        {error ? (
          <p id={errorId} role="alert" className="text-xs text-destructive">{error}</p>
        ) : null}
      </div>
    );
  }
);
Field.displayName = "Field";
