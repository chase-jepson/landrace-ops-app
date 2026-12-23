import type { ReactElement } from "react";

/** Shown when a fresh install has no lessons or articles in it. */
export function ContentNotIncluded({
  what
}: {
  what: "Course content" | "The reference library";
}): ReactElement {
  return (
    <section
      className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="content-not-included"
    >
      <h2 className="text-base font-semibold text-text-primary">
        {what} is not included in this repository.
      </h2>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-text-secondary">
        The pages, quizzes, and certificates work. Add your own content to see
        them filled in.
      </p>
    </section>
  );
}
