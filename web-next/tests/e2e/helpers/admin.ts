/**
 * Supabase admin helpers for E2E tests.
 *
 * These helpers run *inside* the Playwright process (not in the browser),
 * so they need direct access to the Supabase Admin API. The service-role
 * key is read from `process.env.SUPABASE_SERVICE_ROLE_KEY`.
 *
 * NEVER import this module from anything that can run in the browser. All
 * callers must be Playwright spec files or other Node-only test helpers.
 */

const ADMIN_AUTH_PATH = "/auth/v1/admin";

interface SupabaseEnv {
  url: string;
  serviceRoleKey: string;
}

function readSupabaseEnv(): SupabaseEnv {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) is required for E2E admin helpers."
    );
  }
  if (!serviceRoleKey) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is required for E2E admin helpers."
    );
  }
  return { url: url.replace(/\/$/, ""), serviceRoleKey };
}

interface GenerateLinkResponse {
  email_otp?: string;
  hashed_token?: string;
  // Newer responses nest the OTP under `properties`.
  properties?: { email_otp?: string };
}

/**
 * Trigger a recovery email and return the 8-digit OTP that Supabase would
 * send. Uses the admin `generate_link` endpoint with `type=recovery`, which
 * returns the OTP in the response body (no actual email is sent unless the
 * project's email template is configured to do so on its own).
 *
 * This regression-tests commit 5b33957 (Supabase moved from 6-digit to
 * 8-digit recovery OTPs and the reset form was hard-coded to 6).
 */
export async function getRecoveryOtp(email: string): Promise<string | null> {
  const { url, serviceRoleKey } = readSupabaseEnv();
  const res = await fetch(`${url}${ADMIN_AUTH_PATH}/generate_link`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
    body: JSON.stringify({ type: "recovery", email }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`generate_link failed: ${res.status} ${body}`);
  }
  const json = (await res.json()) as GenerateLinkResponse;
  const otp = json.properties?.email_otp ?? json.email_otp ?? null;
  return otp;
}

async function findUserIdByEmail(email: string): Promise<string | null> {
  const { url, serviceRoleKey } = readSupabaseEnv();
  let page = 1;
  while (page < 50) {
    const res = await fetch(
      `${url}${ADMIN_AUTH_PATH}/users?page=${page}&per_page=1000`,
      {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
      }
    );
    if (!res.ok) {
      throw new Error(`admin/users list failed: ${res.status}`);
    }
    const body = (await res.json()) as {
      users?: Array<{ id: string; email?: string }>;
    };
    const users = body.users ?? [];
    const match = users.find(
      (u) => (u.email ?? "").toLowerCase() === email.toLowerCase()
    );
    if (match) return match.id;
    if (users.length < 1000) return null;
    page += 1;
  }
  return null;
}

/**
 * Reset a user's password directly via the Supabase admin API. Used by
 * the recovery spec's afterAll hook to restore the canonical fixture
 * password without spending a second OTP (which would otherwise hit
 * Supabase's per-user OTP rate limit on top of our per-IP one).
 */
export async function restorePasswordByAdmin(
  email: string,
  password: string
): Promise<void> {
  const userId = await findUserIdByEmail(email);
  if (!userId) {
    throw new Error(`restorePasswordByAdmin: user not found for ${email}`);
  }
  const { url, serviceRoleKey } = readSupabaseEnv();
  const res = await fetch(`${url}${ADMIN_AUTH_PATH}/users/${userId}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      `admin/users password update failed: ${res.status} ${body}`
    );
  }
}

/**
 * Delete a user by email. Used by signup spec teardown to clean up the
 * fresh-account it just created. Returns silently if the user does not
 * exist.
 */
export async function deleteUserByEmail(email: string): Promise<void> {
  const { url, serviceRoleKey } = readSupabaseEnv();
  // Admin list_users returns one page at a time. We only ever look up newly-
  // created users so the first page is enough — but we still walk pages
  // until the user is found or the list is exhausted in case the prod
  // user table outgrows a single page.
  let page = 1;
  while (page < 50) {
    const res = await fetch(
      `${url}${ADMIN_AUTH_PATH}/users?page=${page}&per_page=1000`,
      {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
      }
    );
    if (!res.ok) {
      throw new Error(`admin/users list failed: ${res.status}`);
    }
    const body = (await res.json()) as { users?: Array<{ id: string; email?: string }> };
    const users = body.users ?? [];
    const match = users.find(
      (u) => (u.email ?? "").toLowerCase() === email.toLowerCase()
    );
    if (match) {
      const del = await fetch(`${url}${ADMIN_AUTH_PATH}/users/${match.id}`, {
        method: "DELETE",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
      });
      if (!del.ok) {
        throw new Error(`admin/users delete failed: ${del.status}`);
      }
      return;
    }
    if (users.length < 1000) return;
    page += 1;
  }
}
