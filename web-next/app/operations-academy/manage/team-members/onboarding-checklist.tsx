import Link from "next/link";
import type { ReactElement } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  orgName: string;
  seatCap: number;
}

interface ChecklistItem {
  done: boolean;
  text: string;
  cta?: { label: string; href: string };
  /** Greys out the row when true. Used for "locked until prior step done." */
  disabled?: boolean;
}

export function OnboardingChecklist({ orgName, seatCap }: Props): ReactElement {
  const seatsBought = seatCap > 0;
  const items: ChecklistItem[] = [
    { done: true, text: "Create your organization" },
    {
      done: seatsBought,
      text: "Buy seats for your team",
      cta: seatsBought
        ? undefined
        : { label: "Buy seats", href: "/operations-academy/manage/org-settings" },
    },
    {
      done: false,
      text: seatsBought
        ? "Invite your first member"
        : "Invite your first member (locked until you buy seats)",
      disabled: !seatsBought,
    },
    {
      done: false,
      text: "Review required training",
      cta: { label: "Customize roles", href: "/operations-academy/manage/required-training" },
    },
  ];

  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6 shadow-[var(--shadow-card)]">
      <h2 className="text-base font-medium text-text-primary">
        Welcome to {orgName}
      </h2>
      <p className="mt-1 text-sm text-text-secondary">Here is what to do next.</p>

      <ul className="mt-5 flex flex-col gap-3">
        {items.map((item) => (
          <li
            key={item.text}
            className={`flex items-center gap-3 ${item.disabled ? "opacity-50" : ""}`}
          >
            {item.done ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-mint" aria-hidden="true" />
            ) : (
              <Circle className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
            )}
            <span className="flex-1 text-sm text-text-primary">{item.text}</span>
            {item.cta ? (
              <Button asChild variant="ghost" size="sm">
                <Link href={item.cta.href}>{item.cta.label}</Link>
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
