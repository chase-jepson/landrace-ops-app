import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";
import {
  getSeatMath,
  listOrgAdmins,
  listOrgRoster,
  listOrgStores,
} from "@/lib/operations-academy/org/queries";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { OrgInfoSection } from "./org-info-section";
import { SeatsSection } from "./seats-section";
import { StoresSection } from "./stores-section";
import { AdminsSection } from "./admins-section";

export default async function SettingsPage() {
  const { org, userId } = await requireOrgAdmin();

  const [stores, { members }, seatMath, adminUserIds, paymentsEnabled] = await Promise.all([
    listOrgStores(org.id),
    listOrgRoster(org.id),
    getSeatMath(org.id, org.seatCap),
    listOrgAdmins(org.id),
    isFeatureEnabled("payments_enabled"),
  ]);

  return (
    <div className="flex flex-col gap-8 max-w-2xl">
      <OrgInfoSection orgName={org.name} />
      <SeatsSection seats={seatMath} paymentsEnabled={paymentsEnabled} />
      <StoresSection stores={stores} />
      <AdminsSection
        currentUserId={userId}
        adminUserIds={adminUserIds}
        members={members}
      />
    </div>
  );
}
