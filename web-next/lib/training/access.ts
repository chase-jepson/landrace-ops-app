// requireCourseAccess server helper.
//
// Operations Academy is FREE (2026-06-17): every course is granted to any
// signed-in account. Determines whether a userId may read courseSlug. Two
// verdicts now reachable:
//   - "needs_account": anonymous visitor (no userId). The free-account gate
//     (#345): every course requires a free account to open. Signing in with any
//     account grants every course.
//   - "granted": any signed-in user, for any course.
//
// "paywall" remains in the union for callers/back-compat, but the function no
// longer returns it - there is no payment path. The PaywallScreen branch in the
// lesson/quiz pages is therefore unreachable and has been removed.
//
// Server-side only. createServerClient() establishes the per-request auth
// context for the surrounding page; this helper itself only needs userId.

export type AccessVerdict = "granted" | "needs_account" | "paywall";

export async function requireCourseAccess(
  userId: string | null,
  _courseSlug: string,
): Promise<AccessVerdict> {
  // Free-account gate (#345): anonymous visitors must create a free account
  // before opening ANY lesson. Callers show the free-account gate for this.
  if (!userId) return "needs_account";

  // Academy is free: any signed-in account may open any course.
  return "granted";
}
