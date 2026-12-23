"use client";

import { useRouter } from "next/navigation";
import { useCallback, type ReactElement } from "react";
import { ApiError, createRun, errorCopy } from "@/lib/compare/api";
import { useCompareWizard } from "@/lib/compare/state";

interface ReviewStepProps {
  onQueued?: (runId: string) => void;
}

export function ReviewStep({ onQueued }: ReviewStepProps): ReactElement {
  const { state, dispatch } = useCompareWizard();
  const router = useRouter();

  const canQueue = Boolean(
    state.homeStore &&
      state.parsedMenu &&
      state.email.trim() &&
      !state.submitting,
  );

  const onSubmit = useCallback(async () => {
    if (!state.homeStore || !state.parsedMenu) return;
    dispatch({ type: "set_submitting", value: true });
    dispatch({ type: "set_error", error: null });
    try {
      const res = await createRun({
        home_dispensary_id: state.homeStore.id,
        parse_id: state.parsedMenu.parse_id,
        email: state.email.trim(),
      });
      dispatch({ type: "goto_step", step: 3 });
      if (onQueued) {
        onQueued(res.run_id);
      } else {
        router.push(`/market-scan/processing/${res.run_id}`);
      }
    } catch (e) {
      const err =
        e instanceof ApiError
          ? { code: e.code, message: errorCopy(e.code, e.message) }
          : { code: "unknown_error", message: errorCopy("unknown_error") };
      dispatch({ type: "set_error", error: err });
      // Stay on the review step so the operator sees the error in
      // context with their already-entered data — bouncing back to the
      // menu step would read the file again for no reason.
    } finally {
      dispatch({ type: "set_submitting", value: false });
    }
  }, [state, dispatch, router, onQueued]);

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6">
        <dl className="flex flex-col gap-3 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-text-secondary">Store</dt>
            <dd className="text-right text-text-primary">
              {state.homeStore
                ? `${state.homeStore.name}${state.homeStore.city ? `, ${state.homeStore.city}` : ""}`
                : "-"}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-text-secondary">Products in the menu</dt>
            <dd className="text-right text-text-primary">
              {state.parsedMenu?.product_count ?? 0}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-text-secondary">Report email</dt>
            <dd className="text-right text-text-primary">
              {state.email || "-"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          onClick={() => dispatch({ type: "goto_step", step: 1 })}
          className="rounded-[var(--radius-input)] border border-border bg-bg-elevated px-4 py-2 text-sm text-text-secondary hover:border-border-active hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        >
          Back
        </button>
        <button
          type="button"
          onClick={onSubmit}
          disabled={!canQueue}
          data-testid="queue-cta"
          className="rounded-[var(--radius-input)] border border-mint-glow bg-mint-soft px-4 py-3 text-sm font-semibold text-mint transition hover:shadow-[var(--shadow-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow disabled:cursor-not-allowed disabled:opacity-50"
        >
          {state.submitting ? "Processing your report…" : "Queue my report"}
        </button>
      </div>
    </div>
  );
}
