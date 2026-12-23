import type { ReactElement } from "react";
import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";
import {
  listOrgRoster,
  listOrgRolesWithRequired,
  getCourseProgressByUser,
  getCourseLessonTotals
} from "@/lib/operations-academy/org/queries";
import { sortCoursesForMatrix } from "@/lib/operations-academy/org/course-order";
import { listCoursesWithStats } from "@/lib/training/queries";

export default async function ReportsPage(): Promise<ReactElement> {
  const { org } = await requireOrgAdmin();

  const [{ members }, roles, coursesUnsorted, totals] = await Promise.all([
    listOrgRoster(org.id),
    listOrgRolesWithRequired(org.id),
    listCoursesWithStats(),
    getCourseLessonTotals()
  ]);
  const courses = sortCoursesForMatrix(coursesUnsorted);

  // Filter members to active + deactivated (drop pending invites — they
  // have no progress to report on yet).
  const reportableMembers = members.filter(
    (m) => m.status === "active" || m.status === "deactivated"
  );
  const userIds = reportableMembers.map((m) => m.userId);

  const progress = await getCourseProgressByUser(userIds);

  // Lookup tables for the matrix.
  const roleBySlug = new Map(roles.map((r) => [r.slug, r]));
  const requiredCoursesByRoleSlug = new Map<string, Set<string>>();
  for (const r of roles) {
    requiredCoursesByRoleSlug.set(r.slug, new Set(r.requiredCourseIds));
  }

  // Sort rows: active first (by display name), then deactivated (by
  // display name).
  const rows = [...reportableMembers].sort((a, b) => {
    if (a.status !== b.status) return a.status === "active" ? -1 : 1;
    const an = (a.displayName ?? "").toLowerCase();
    const bn = (b.displayName ?? "").toLowerCase();
    return an.localeCompare(bn);
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-base font-medium text-text-primary">
          Course completion by member
        </h2>
        <p className="mt-1 text-sm text-text-muted">
          Each cell shows the percent of lessons completed for that course.
          Required courses are tinted. Click 100% to download a member&apos;s
          completion certificate.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-text-muted">No members yet.</p>
      ) : (
        <div className="rounded-[var(--radius-card)] border border-border bg-bg-elevated overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse" data-testid="reports-table">
              <thead>
                <tr className="border-b border-border bg-bg-elevated">
                  <th className="sticky left-0 z-10 bg-bg-elevated text-left px-3 py-2 font-medium text-text-secondary min-w-[12rem]">
                    Team Member
                  </th>
                  <th className="sticky left-[12rem] z-10 bg-bg-elevated text-left px-3 py-2 font-medium text-text-secondary min-w-[10rem]">
                    Role
                  </th>
                  {courses.map((course) => (
                    <th
                      key={course.id}
                      className="px-2 py-2 text-center align-middle w-20 min-w-[5rem] max-w-[5rem]"
                    >
                      <span className="block text-xs font-medium text-text-secondary leading-tight line-clamp-2 break-words">
                        {course.title}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((member) => {
                  const role = member.roleSlug ? roleBySlug.get(member.roleSlug) : null;
                  const required = member.roleSlug
                    ? requiredCoursesByRoleSlug.get(member.roleSlug) ?? new Set<string>()
                    : new Set<string>();
                  const userProgress = progress[member.userId] ?? {};
                  const isDeactivated = member.status === "deactivated";

                  return (
                    <tr
                      key={member.userId}
                      className={`border-b border-border-subtle last:border-0 hover:bg-surface-1/40 ${
                        isDeactivated ? "opacity-60" : ""
                      }`}
                    >
                      <td className="sticky left-0 z-10 bg-bg-elevated px-3 py-2 text-text-primary whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span>{member.displayName ?? "-"}</span>
                          {isDeactivated ? (
                            <span className="rounded-full border border-border px-2 py-0.5 text-[10px] uppercase tracking-wide text-text-muted">
                              Deactivated
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="sticky left-[12rem] z-10 bg-bg-elevated px-3 py-2 text-text-secondary whitespace-nowrap">
                        {role?.name ?? "-"}
                      </td>
                      {courses.map((course) => {
                        const cell = userProgress[course.id];
                        const total = cell?.total ?? totals[course.id] ?? 0;
                        const passed = cell?.passed ?? 0;
                        const pct = total > 0 ? Math.round((passed / total) * 100) : 0;
                        const isRequired = required.has(course.id);

                        return (
                          <ProgressCell
                            key={course.id}
                            pct={pct}
                            isRequired={isRequired}
                            userId={member.userId}
                            courseId={course.id}
                          />
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

interface ProgressCellProps {
  pct: number;
  isRequired: boolean;
  userId: string;
  courseId: string;
}

function ProgressCell({ pct, isRequired, userId, courseId }: ProgressCellProps): ReactElement {
  const isComplete = pct >= 100;

  // Required cells get a subtle mint tint so the eye can scan a row and
  // see which courses the user has to complete vs. ones they're picking
  // up optionally.
  const bg = isRequired ? "bg-mint/5" : "";

  // Color the percentage by progress band so the matrix is scannable.
  let textColor = "text-text-muted";
  if (isComplete) textColor = "text-mint";
  else if (pct > 0) textColor = "text-text-primary";

  if (isComplete) {
    return (
      <td className={`px-2 py-2 text-center text-xs ${bg}`}>
        <a
          href={`/api/cert/by-user-course?user_id=${userId}&course_id=${courseId}`}
          className={`${textColor} font-medium hover:underline`}
          data-testid={`cert-link-${userId}-${courseId}`}
        >
          100%
        </a>
      </td>
    );
  }

  return (
    <td className={`px-2 py-2 text-center text-xs ${textColor} ${bg}`}>{pct}%</td>
  );
}
