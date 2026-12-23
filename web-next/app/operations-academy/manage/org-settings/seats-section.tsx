// v1: payments_enabled = false path only.
// When payments_enabled becomes true in a future phase, add a buy-seats modal here
// with seat-permanence warning + locked checkbox + quantity picker + Stripe checkout button.
// For now: always render the "Contact us" text, never the Stripe CTA.

import type { SeatMath } from "@/lib/operations-academy/org/types";

interface SeatsSectionProps {
  seats: SeatMath;
  paymentsEnabled: boolean;
}

export function SeatsSection({ seats, paymentsEnabled }: SeatsSectionProps) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">Seats</h3>
      <div className="rounded-[var(--radius-card)] border border-border p-4 flex flex-col gap-2">
        <div className="flex items-center gap-6 text-sm">
          <span className="text-text-muted">
            Cap: <strong className="text-text-primary">{seats.cap}</strong>
          </span>
          <span className="text-text-muted">
            Used: <strong className="text-text-primary">{seats.consumed}</strong>
          </span>
          <span className="text-text-muted">
            Available: <strong className="text-text-primary">{seats.available}</strong>
          </span>
        </div>

        {paymentsEnabled ? (
          // Future: render Stripe modal trigger here.
          // Seat purchases are permanent and non-refundable.
          <p className="text-xs text-text-muted">
            Seat purchases are permanent and non-refundable. Contact us to discuss changes.
          </p>
        ) : null}
      </div>
    </section>
  );
}
