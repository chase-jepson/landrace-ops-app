import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";
import {
  deriveMemberRequiredProgress,
  getCompletedCourseIdsByUser,
  getSeatMath,
  listOrgRolesWithRequired,
  listOrgRoster,
  listOrgStores,
} from "@/lib/operations-academy/org/queries";
import { MembersTable } from "./members-table";
import { OnboardingChecklist } from "./onboarding-checklist";

export default async function MembersPage() {
  const { org } = await requireOrgAdmin();
  const [{ members, invites }, roles, stores, seatMath] = await Promise.all([
    listOrgRoster(org.id),
    listOrgRolesWithRequired(org.id),
    listOrgStores(org.id),
    getSeatMath(org.id, org.seatCap),
  ]);

  const requiredCourseIdsByRole: Record<string, string[]> = {};
  for (const r of roles) requiredCourseIdsByRole[r.slug] = r.requiredCourseIds;

  const userIds = members.map((m) => m.userId);
  const completedByUser = await getCompletedCourseIdsByUser(userIds);

  const now = new Date();
  const memberProgress = members.map((m) =>
    deriveMemberRequiredProgress({
      userId: m.userId,
      roleSlug: m.roleSlug,
      requiredCourseIdsByRole,
      completedCourseIdsByUser: completedByUser,
      acceptedInviteAt: m.acceptedInviteAt,
      overdueDays: org.overdueDays,
      now,
    })
  );

  const showOnboarding = members.length === 0 && invites.length === 0;

  return (
    <div className="flex flex-col gap-6">
      {showOnboarding ? <OnboardingChecklist orgName={org.name} seatCap={org.seatCap} /> : null}
      <MembersTable
        org={org}
        seats={seatMath}
        members={members}
        invites={invites}
        roles={roles}
        stores={stores}
        progress={memberProgress}
      />
    </div>
  );
}
