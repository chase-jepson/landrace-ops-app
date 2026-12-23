import { createServerClient } from "@/lib/supabase-server";
import { OrganizationsSectionClient } from "./organizations-section-client";

export async function OrganizationsSection() {
  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: adminRow } = await supabase
    .from("organization_admins")
    .select("org_id, organizations(name)")
    .eq("user_id", user.id)
    .maybeSingle();

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Organizations</h2>
      <OrganizationsSectionClient
        existingOrg={
          adminRow
            ? {
                id: (adminRow as { org_id: string }).org_id,
                name:
                  (adminRow as { organizations: { name: string } | { name: string }[] })
                    .organizations &&
                  (Array.isArray(
                    (adminRow as { organizations: { name: string } | { name: string }[] })
                      .organizations
                  )
                    ? ((adminRow as { organizations: { name: string }[] }).organizations[0]
                        ?.name ?? "")
                    : ((adminRow as unknown as { organizations: { name: string } }).organizations
                        .name ?? ""))
              }
            : null
        }
      />
    </section>
  );
}
