"use server";

import "server-only";

import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { createServerClient } from "@/lib/supabase-server";
import { getSeatMath } from "@/lib/operations-academy/org/queries";

const schema = z.object({
  org_id: z.string().uuid("org_id must be a valid UUID."),
  seat_cap: z
    .number({ error: "seat_cap must be a number." })
    .int("seat_cap must be an integer.")
    .min(0, "seat_cap must be a non-negative integer."),
});

export type SetSeatCapResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function setSeatCapAction(
  _prev: SetSeatCapResult | undefined,
  formData: FormData
): Promise<SetSeatCapResult> {
  await requireAdmin();

  const rawCap = formData.get("seat_cap");
  const parsed = schema.safeParse({
    org_id: formData.get("org_id"),
    seat_cap: rawCap !== null ? Number(rawCap) : undefined,
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  const { org_id, seat_cap } = parsed.data;

  // Load the org to get the current cap so we can compute seat math.
  const supabase = await createServerClient();
  const { data: orgData } = await supabase
    .from("organizations")
    .select("seat_cap")
    .eq("id", org_id)
    .maybeSingle();

  if (!orgData) {
    return { ok: false, error: "Organization not found." };
  }

  const currentCap = (orgData as { seat_cap: number }).seat_cap;
  const seatMath = await getSeatMath(org_id, currentCap);

  // Refuse to set cap below current consumption.
  if (seat_cap < seatMath.consumed) {
    return {
      ok: false,
      error: `Cannot set cap to ${seat_cap}: ${seatMath.consumed} seat(s) are currently consumed. Set a value of at least ${seatMath.consumed}.`,
      fieldErrors: {
        seat_cap: `Must be at least ${seatMath.consumed} (current consumption).`,
      },
    };
  }

  const { error } = await supabase
    .from("organizations")
    .update({ seat_cap })
    .eq("id", org_id);

  if (error) {
    return { ok: false, error: "Failed to update seat cap. Try again." };
  }

  return { ok: true };
}
