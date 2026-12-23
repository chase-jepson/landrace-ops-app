import { createServerClient } from "@/lib/supabase-server";
import { getSeatMath } from "@/lib/operations-academy/org/queries";
import { SetSeatCapForm } from "./set-seat-cap-form";
import { requireAdmin } from "@/lib/admin/auth";

interface OrgRow {
  id: string;
  name: string;
  seat_cap: number;
}

// Checks for an admin itself: getSeatMath() uses the service-role client, and
// Next.js can render this page without running the layout's guard.
export default async function AdminOrgsPage() {
  await requireAdmin();
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("organizations")
    .select("id, name, seat_cap")
    .order("name");

  const orgs = (data ?? []) as OrgRow[];

  // Load seat math for all orgs in parallel.
  const seatMathResults = await Promise.all(
    orgs.map((o) => getSeatMath(o.id, o.seat_cap))
  );

  const rows = orgs.map((o, i) => ({
    org: o,
    seatMath: seatMathResults[i],
  }));

  return (
    <div className="mx-auto max-w-4xl px-6 py-10 flex flex-col gap-6">
      <header className="flex items-baseline justify-between">
        <h1 className="text-xl font-semibold text-text-primary">Organizations</h1>
        <span className="text-sm text-text-muted">{orgs.length} total</span>
      </header>

      {rows.length === 0 ? (
        <p className="text-sm text-text-muted">No organizations yet.</p>
      ) : (
        <table className="w-full text-sm border-collapse" data-testid="orgs-table">
          <thead>
            <tr className="border-b border-border text-left text-xs text-text-muted uppercase tracking-wide">
              <th className="py-2 pr-4 font-medium">Org name</th>
              <th className="py-2 pr-4 font-medium">Cap</th>
              <th className="py-2 pr-4 font-medium">Consumed</th>
              <th className="py-2 font-medium">Set cap</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ org, seatMath }) => (
              <tr key={org.id} className="border-b border-border-subtle">
                <td className="py-3 pr-4 text-text-primary font-medium">{org.name}</td>
                <td className="py-3 pr-4 text-text-primary">{seatMath.cap}</td>
                <td className="py-3 pr-4 text-text-primary">{seatMath.consumed}</td>
                <td className="py-3">
                  <SetSeatCapForm orgId={org.id} currentCap={org.seat_cap} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
