"use client";

import { useEffect, useState, type ReactElement } from "react";
import {
  Modal,
  ModalContent,
  ModalDescription,
  ModalHeader,
  ModalTitle,
} from "@/components/ui/modal";
import {
  CompareWizardProvider,
  useCompareWizard,
  type CompareWizardSeed,
} from "@/lib/compare/state";
import { createBrowserClient } from "@/lib/supabase-browser";
import { MenuStep } from "./MenuStep";
import { ReviewStep } from "./ReviewStep";
import { StepIndicator } from "./StepIndicator";

interface CompareWizardModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CompareWizardModal({
  open,
  onOpenChange,
}: CompareWizardModalProps): ReactElement {
  // null = "still loading the seed"; we delay-render the provider so it can
  // initialize against the user's saved home store + email instead of blank
  // values. This is the only way to seed a useReducer's initial state without
  // a re-mount.
  const [seed, setSeed] = useState<CompareWizardSeed | null>(null);

  useEffect(() => {
    if (!open) {
      setSeed(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const next = await loadWizardSeed();
      if (!cancelled) setSeed(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent className="max-w-3xl">
        <ModalHeader>
          <ModalTitle>Run a competitive comparison</ModalTitle>
          <ModalDescription>
            We analyze your 10 nearest competitors and grade your menu across 8
            dimensions.
          </ModalDescription>
        </ModalHeader>
        {seed === null ? (
          <p className="px-1 py-3 text-sm text-text-muted">Loading…</p>
        ) : (
          <CompareWizardProvider seed={seed}>
            <WizardBody onClose={() => onOpenChange(false)} />
          </CompareWizardProvider>
        )}
      </ModalContent>
    </Modal>
  );
}

async function loadWizardSeed(): Promise<CompareWizardSeed> {
  // Best-effort: any failure here just falls through to a blank wizard.
  try {
    const supabase = createBrowserClient();
    const { data: userResp } = await supabase.auth.getUser();
    const user = userResp?.user ?? null;
    if (!user) return {};
    const email = user.email ?? "";

    const { data: profile } = await supabase
      .from("user_profiles")
      .select("home_dispensary_id")
      .eq("user_id", user.id)
      .maybeSingle();
    const homeId = profile?.home_dispensary_id ?? null;
    if (!homeId) return { email };

    const { data: disp } = await supabase
      .from("dispensaries")
      .select("id, name, city, state, latitude, longitude")
      .eq("id", homeId)
      .maybeSingle();
    if (!disp) return { email };

    return {
      email,
      homeStore: {
        id: disp.id,
        name: disp.name ?? "",
        city: disp.city ?? "",
        state: disp.state ?? "",
        lat: typeof disp.latitude === "number" ? disp.latitude : 0,
        lng: typeof disp.longitude === "number" ? disp.longitude : 0,
      },
    };
  } catch {
    return {};
  }
}

interface WizardBodyProps {
  onClose: () => void;
}

function WizardBody({ onClose }: WizardBodyProps): ReactElement {
  const { state } = useCompareWizard();

  // When the queue succeeds, ReviewStep navigates the browser away -
  // close the modal so the router push lands on a clean page.
  useEffect(() => {
    if (state.step === 3) {
      onClose();
    }
  }, [state.step, onClose]);

  return (
    <div className="flex flex-col gap-6">
      <StepIndicator currentStep={state.step} />
      {/*
        Stable container so screen readers don't re-announce a stale message
        when state.error transitions through truthy → falsy → truthy with
        the same text (review M-3 a11y). Empty content is announced as a
        no-op by AT.
      */}
      <div
        role="alert"
        aria-live="polite"
        data-testid="wizard-error"
        className={
          state.error
            ? "rounded-[var(--radius-card)] border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            : "sr-only"
        }
      >
        {state.error?.message ?? ""}
      </div>
      {state.step === 1 ? <MenuStep /> : null}
      {state.step === 2 ? <ReviewStep /> : null}
      {state.step === 3 ? (
        <p className="text-sm text-text-secondary">Processing your report…</p>
      ) : null}
    </div>
  );
}
