// web-next/lib/operations-academy/org/queries.ts
// All loader functions use the service-role client because the existing org
// RLS SELECT policies require a co-existing organization_members row, which
// admins (especially fresh org creators) do not always have. Authorization is
// established upstream by requireOrgAdmin() in auth.ts; the queries trust the
// caller and scope by the verified org_id.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import type {
  MemberRequiredProgress,
  OrgInvite,
  OrgMember,
  OrgRoleWithRequiredCourses,
  OrgStore,
  SeatMath
} from "./types";
import { computeSeatMath } from "./seats";

interface DeriveProgressInput {
  userId: string;
  roleSlug: string | null;
  requiredCourseIdsByRole: Record<string, string[]>;
  completedCourseIdsByUser: Record<string, Set<string>>;
  acceptedInviteAt: string | null;
  overdueDays: number;
  now: Date;
}

/**
 * Pure function. Folds raw join results into a per-member progress shape
 * consumed by the Members table. Tested in isolation.
 */
export function deriveMemberRequiredProgress(
  input: DeriveProgressInput
): MemberRequiredProgress {
  const required = input.roleSlug
    ? input.requiredCourseIdsByRole[input.roleSlug] ?? []
    : [];
  const completed = input.completedCourseIdsByUser[input.userId] ?? new Set();
  const totalRequired = required.length;
  const totalCompleted = required.filter((id) => completed.has(id)).length;
  const pctComplete = totalRequired === 0 ? 0 : Math.round((totalCompleted / totalRequired) * 100);

  let isOverdue = false;
  if (input.acceptedInviteAt && totalRequired > 0 && totalCompleted < totalRequired) {
    const accepted = new Date(input.acceptedInviteAt);
    const dayMs = 24 * 60 * 60 * 1000;
    const daysSince = (input.now.getTime() - accepted.getTime()) / dayMs;
    isOverdue = daysSince > input.overdueDays;
  }

  return {
    userId: input.userId,
    roleSlug: input.roleSlug,
    totalRequired,
    totalCompleted,
    pctComplete,
    isOverdue
  };
}

/**
 * Loads the seat math for an org. Counts members + valid pending invites.
 */
export async function getSeatMath(orgId: string, cap: number): Promise<SeatMath> {
  const supabase = createServiceRoleClient();
  const [members, invites] = await Promise.all([
    supabase
      .from("organization_members")
      .select("deactivated_at")
      .eq("org_id", orgId),
    supabase
      .from("organization_invites")
      .select("accepted_at, expires_at")
      .eq("org_id", orgId)
  ]);
  return computeSeatMath({
    cap,
    members:
      ((members.data ?? []) as Array<{ deactivated_at: string | null }>).map((m) => ({
        deactivatedAt: m.deactivated_at
      })),
    invites:
      ((invites.data ?? []) as Array<{ accepted_at: string | null; expires_at: string }>).map(
        (i) => ({ acceptedAt: i.accepted_at, expiresAt: i.expires_at })
      ),
    now: new Date()
  });
}

/**
 * Returns the org's roles with their required-course id arrays attached.
 */
export async function listOrgRolesWithRequired(
  orgId: string
): Promise<OrgRoleWithRequiredCourses[]> {
  const supabase = createServiceRoleClient();
  const [roles, mappings] = await Promise.all([
    supabase
      .from("organization_roles")
      .select("id, org_id, slug, name, is_default, created_at")
      .eq("org_id", orgId)
      .order("created_at"),
    supabase
      .from("organization_role_required_courses")
      .select("role_id, course_id")
      .eq("org_id", orgId)
  ]);
  const byRole = new Map<string, string[]>();
  for (const m of (mappings.data ?? []) as Array<{ role_id: string; course_id: string }>) {
    const arr = byRole.get(m.role_id) ?? [];
    arr.push(m.course_id);
    byRole.set(m.role_id, arr);
  }
  return ((roles.data ?? []) as Array<{
    id: string;
    org_id: string;
    slug: string;
    name: string;
    is_default: boolean;
    created_at: string;
  }>).map((r) => ({
    id: r.id,
    orgId: r.org_id,
    slug: r.slug,
    name: r.name,
    isDefault: r.is_default,
    createdAt: r.created_at,
    requiredCourseIds: byRole.get(r.id) ?? []
  }));
}

export async function listOrgStores(orgId: string): Promise<OrgStore[]> {
  const supabase = createServiceRoleClient();
  const { data } = await supabase
    .from("organization_stores")
    .select("id, org_id, name, created_at")
    .eq("org_id", orgId)
    .order("name");
  return ((data ?? []) as Array<{ id: string; org_id: string; name: string; created_at: string }>).map(
    (s) => ({ id: s.id, orgId: s.org_id, name: s.name, createdAt: s.created_at })
  );
}

/**
 * Look up auth.users emails for a set of user ids using the service-role
 * admin API. RLS hides auth.users from authenticated clients, so this is
 * the only path.
 *
 * ECC supabase/M-11: was listUsers({page, perPage:1000}) which is O(N)
 * over the entire project user count. Now uses getUserById in parallel,
 * which is O(M) where M = ids.size (typically org roster ~10-100 users).
 * Cheaper, scales with org size not project size, and the parallel fanout
 * caps at GOMAXPROCS-style concurrency to keep the auth admin API quiet.
 */
const GET_USER_CONCURRENCY = 8;

async function getEmailsForUserIds(
  supabase: SupabaseClient,
  userIds: Set<string>
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (userIds.size === 0) return out;

  const ids = [...userIds];
  let cursor = 0;

  async function worker(): Promise<void> {
    while (true) {
      const i = cursor++;
      if (i >= ids.length) return;
      const id = ids[i];
      const { data, error } = await supabase.auth.admin.getUserById(id);
      if (error || !data?.user?.email) continue;
      out.set(id, data.user.email);
    }
  }

  const workers = Array.from(
    { length: Math.min(GET_USER_CONCURRENCY, ids.length) },
    () => worker()
  );
  await Promise.all(workers);
  return out;
}

/**
 * Loads the full member roster for an org, including pending invites
 * folded into the same list. Joins display_name from user_profiles and
 * email from auth.users (via service-role admin API).
 */
export async function listOrgRoster(orgId: string): Promise<{
  members: OrgMember[];
  invites: OrgInvite[];
}> {
  const supabase = createServiceRoleClient();

  // Phase 3.2 review H-3: scope user_profiles + auth.users lookups to the
  // org's actual members. user_profiles has no org_id column, so we have
  // to learn the member set first, then fetch profiles + emails in for
  // only those user_ids. Adds one round trip but bounds the row count
  // to organization size instead of project-wide user count.
  const [members, memberStores, invites] = await Promise.all([
    supabase
      .from("organization_members")
      .select("user_id, role, role_slug, joined_at, accepted_invite_at, deactivated_at")
      .eq("org_id", orgId),
    supabase
      .from("organization_member_stores")
      .select("user_id, store_id")
      .eq("org_id", orgId),
    supabase
      .from("organization_invites")
      .select("id, email, invited_by, role_slug, store_ids, expires_at, accepted_at, created_at")
      .eq("org_id", orgId)
  ]);

  const memberUserIds = new Set(
    ((members.data ?? []) as Array<{ user_id: string }>).map((m) => m.user_id)
  );
  const memberUserIdList = Array.from(memberUserIds);

  const [profiles, emailByUser] = await Promise.all([
    memberUserIdList.length === 0
      ? Promise.resolve({ data: [] as Array<{ user_id: string; display_name: string | null }> })
      : supabase
          .from("user_profiles")
          .select("user_id, display_name")
          .in("user_id", memberUserIdList),
    getEmailsForUserIds(supabase, memberUserIds)
  ]);

  const profileByUser = new Map<string, string | null>();
  for (const p of (profiles.data ?? []) as Array<{ user_id: string; display_name: string | null }>) {
    profileByUser.set(p.user_id, p.display_name);
  }
  const storesByUser = new Map<string, string[]>();
  for (const s of (memberStores.data ?? []) as Array<{ user_id: string; store_id: string }>) {
    const arr = storesByUser.get(s.user_id) ?? [];
    arr.push(s.store_id);
    storesByUser.set(s.user_id, arr);
  }

  const memberRows: OrgMember[] = ((members.data ?? []) as Array<{
    user_id: string;
    role: string;
    role_slug: string | null;
    joined_at: string;
    accepted_invite_at: string | null;
    deactivated_at: string | null;
  }>).map((m) => ({
    orgId,
    userId: m.user_id,
    email: emailByUser.get(m.user_id) ?? "",
    displayName: profileByUser.get(m.user_id) ?? null,
    role: m.role === "admin" ? "admin" : "member",
    roleSlug: m.role_slug,
    storeIds: storesByUser.get(m.user_id) ?? [],
    joinedAt: m.joined_at,
    acceptedInviteAt: m.accepted_invite_at,
    deactivatedAt: m.deactivated_at,
    status: m.deactivated_at ? "deactivated" : "active"
  }));

  const now = new Date();
  const inviteRows: OrgInvite[] = ((invites.data ?? []) as Array<{
    id: string;
    email: string;
    invited_by: string | null;
    role_slug: string | null;
    store_ids: string[] | null;
    expires_at: string;
    accepted_at: string | null;
    created_at: string;
  }>).map((i) => {
    const status: OrgInvite["status"] = i.accepted_at
      ? "accepted"
      : new Date(i.expires_at) < now
      ? "expired"
      : "pending";
    return {
      id: i.id,
      orgId,
      email: i.email,
      invitedBy: i.invited_by,
      roleSlug: i.role_slug,
      storeIds: i.store_ids ?? [],
      expiresAt: i.expires_at,
      acceptedAt: i.accepted_at,
      createdAt: i.created_at,
      status
    };
  });

  return { members: memberRows, invites: inviteRows };
}

/**
 * Returns the set of completed course ids for a list of users in this org.
 * Read from user_path_completion (one row per user-course completion).
 */
/**
 * Returns the user_ids of all admins for the given org.
 */
export async function listOrgAdmins(orgId: string): Promise<string[]> {
  const supabase = createServiceRoleClient();
  const { data } = await supabase
    .from("organization_admins")
    .select("user_id")
    .eq("org_id", orgId);
  return ((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id);
}

/**
 * Returns a map of role_id → count of organization_members holding that role
 * (active OR deactivated). Used by RolesMatrix to determine whether delete is safe.
 */
export async function getRoleHeldCounts(orgId: string): Promise<Record<string, number>> {
  const supabase = createServiceRoleClient();
  const [roles, members] = await Promise.all([
    supabase
      .from("organization_roles")
      .select("id, slug")
      .eq("org_id", orgId),
    supabase
      .from("organization_members")
      .select("role_slug")
      .eq("org_id", orgId)
  ]);

  const roleSlugToId = new Map<string, string>();
  for (const r of (roles.data ?? []) as Array<{ id: string; slug: string }>) {
    roleSlugToId.set(r.slug, r.id);
  }

  const counts: Record<string, number> = {};
  for (const m of (members.data ?? []) as Array<{ role_slug: string | null }>) {
    if (!m.role_slug) continue;
    const id = roleSlugToId.get(m.role_slug);
    if (!id) continue;
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

export async function getCompletedCourseIdsByUser(
  userIds: string[]
): Promise<Record<string, Set<string>>> {
  if (userIds.length === 0) return {};
  const supabase = createServiceRoleClient();
  const { data } = await supabase
    .from("user_path_completion")
    .select("user_id, course_id")
    .in("user_id", userIds);
  const out: Record<string, Set<string>> = {};
  for (const row of (data ?? []) as Array<{ user_id: string; course_id: string }>) {
    if (!out[row.user_id]) out[row.user_id] = new Set();
    out[row.user_id].add(row.course_id);
  }
  return out;
}

/**
 * Per-(user, course) lesson-completion progress for the org reports page.
 *
 * Returns: { userId: { courseId: { passed: number, total: number } } }
 *
 * "passed" counts user_progress rows with passed=true for lessons in that
 * course. "total" is the lesson count of the course. Both are used by the
 * caller to compute the % complete display. A user with zero progress in a
 * course gets a missing courseId entry — callers should treat absent as 0.
 */
export async function getCourseProgressByUser(
  userIds: string[]
): Promise<Record<string, Record<string, { passed: number; total: number }>>> {
  if (userIds.length === 0) return {};
  const supabase = createServiceRoleClient();

  const [lessonsRes, progressRes] = await Promise.all([
    supabase.from("lessons").select("id, course_id"),
    supabase
      .from("user_progress")
      .select("user_id, lesson_id, passed")
      .in("user_id", userIds)
      .eq("passed", true)
  ]);

  // lessonId -> courseId
  const courseByLesson = new Map<string, string>();
  // courseId -> total lessons
  const totalsByCourse = new Map<string, number>();
  for (const l of (lessonsRes.data ?? []) as Array<{ id: string; course_id: string }>) {
    courseByLesson.set(l.id, l.course_id);
    totalsByCourse.set(l.course_id, (totalsByCourse.get(l.course_id) ?? 0) + 1);
  }

  const out: Record<string, Record<string, { passed: number; total: number }>> = {};
  for (const row of (progressRes.data ?? []) as Array<{
    user_id: string;
    lesson_id: string;
    passed: boolean;
  }>) {
    const courseId = courseByLesson.get(row.lesson_id);
    if (!courseId) continue;
    const userBucket = out[row.user_id] ?? (out[row.user_id] = {});
    const cell = userBucket[courseId] ?? (userBucket[courseId] = {
      passed: 0,
      total: totalsByCourse.get(courseId) ?? 0
    });
    cell.passed += 1;
  }

  // Backfill totals for users who have *no* progress in a given course but
  // we still want to show 0/N — handled by the caller via totalsByCourse.
  // We expose totals via a side channel: attach them to a stable sentinel
  // user id is awkward; instead callers should pass total counts separately.
  // Keep this fn focused on (user, course) → passed; totals come from
  // getCourseLessonTotals.

  return out;
}

/**
 * Total lesson count per course. Used alongside getCourseProgressByUser
 * so the reports page can compute % complete for users who have no
 * progress rows yet.
 */
export async function getCourseLessonTotals(): Promise<Record<string, number>> {
  const supabase = createServiceRoleClient();
  const { data } = await supabase.from("lessons").select("course_id");
  const totals: Record<string, number> = {};
  for (const row of (data ?? []) as Array<{ course_id: string }>) {
    totals[row.course_id] = (totals[row.course_id] ?? 0) + 1;
  }
  return totals;
}
