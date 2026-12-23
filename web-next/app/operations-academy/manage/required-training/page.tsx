import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";
import {
  listOrgRolesWithRequired,
  getRoleHeldCounts,
} from "@/lib/operations-academy/org/queries";
import { sortCoursesForMatrix } from "@/lib/operations-academy/org/course-order";
import { listCoursesWithStats } from "@/lib/training/queries";
import { RolesMatrix } from "./roles-matrix";

export default async function RequiredTrainingPage() {
  const { org } = await requireOrgAdmin();
  const [roles, coursesUnsorted, rolesHeldCounts] = await Promise.all([
    listOrgRolesWithRequired(org.id),
    listCoursesWithStats(),
    getRoleHeldCounts(org.id),
  ]);
  const courses = sortCoursesForMatrix(coursesUnsorted);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-base font-medium">Required training by role</h2>
        <p className="mt-1 text-sm text-text-muted">
          Assign required courses to each role. Members will be marked overdue if they
          haven&apos;t completed them within {org.overdueDays} days of joining.
        </p>
      </div>
      <RolesMatrix
        org={{ id: org.id, name: org.name }}
        roles={roles}
        courses={courses}
        rolesHeldCounts={rolesHeldCounts}
      />
    </div>
  );
}
