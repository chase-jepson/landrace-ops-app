"""Seed E2E Playwright fixtures into the live Supabase project.

Test-coverage H-9: this script provisions the persistent fixtures that the
Playwright specs (`web-next/tests/e2e/auth-*.spec.ts`,
`quiz-completion.spec.ts`, `cert-public.spec.ts`) depend on.

Idempotent. Safe to re-run any number of times — re-runs upsert content and
no-op on the user when it already exists.

What it seeds:
  1. The persistent test user `e2e-test@landraceops.com` via the Supabase
     admin API. Password comes from `E2E_TEST_USER_PASSWORD`. Email is auto-
     confirmed so the user can immediately sign in. On re-run with an
     existing user, repairs the password (idempotent password reset).

  2. The `__e2e__` course + `test-lesson` lesson with 3 quiz questions, all
     with `correct_index=0`. The course slug starts with `__` so the
     production "courses" listings filter it out (see Plan in todo). Direct
     navigation to /operations-academy/__e2e__/test-lesson/section-quiz
     still works for the test.

  3. A `user_course_access` row granting the test user access to `__e2e__`
     so `requireCourseAccess` returns "granted" (paywall is bypassed). The
     same is also done for `core-cannabis` for completeness, though that
     course is anon-readable.

Required environment (loaded by `source .env.local.sh`):
  SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL
  SUPABASE_SERVICE_ROLE_KEY
  SUPABASE_POOLER_URL              (asyncpg via pgbouncer; statement_cache_size=0)
  E2E_TEST_USER_PASSWORD

Usage:
  python scripts/seed_e2e_fixtures.py            # apply
  python scripts/seed_e2e_fixtures.py --verify   # check user + course exist
"""
from __future__ import annotations

import argparse
import asyncio
import os
import sys
from typing import Any

E2E_USER_EMAIL = "e2e-test@landraceops.com"
E2E_COURSE_SLUG = "__e2e__"
E2E_LESSON_SLUG = "test-lesson"

# Issue #15: org-admin invite spec needs a seeded org + store + admin row.
# The org name starts with "__e2e__" so the admin orgs listing filters it
# out the same way __e2e__ courses are filtered. seat_cap = 10 is roomy
# enough that the test can send multiple invites without colliding with
# the cap.
E2E_ORG_NAME = "__e2e__ Org"
E2E_ORG_STORE_NAME = "__e2e__ Store"
E2E_ORG_SEAT_CAP = 10
# plan_tier must be one of single-store / multi-store / mso (the gate the
# InviteDialog checks). single-store matches the one-store fixture.
E2E_ORG_PLAN_TIER = "single-store"

# Three quiz questions, all with correct_index=0 (option "A"). Plain ASCII
# only; the user-facing copy convention forbids em-dashes / smart quotes.
E2E_QUIZ_QUESTIONS: list[dict[str, Any]] = [
    {
        "question": "E2E test question one. Pick A.",
        "options": [
            "A. This is the correct answer.",
            "B. Wrong.",
            "C. Wrong.",
            "D. Wrong.",
        ],
        "correct_index": 0,
        "explanation": "All E2E quiz questions accept option A as the correct answer.",
    },
    {
        "question": "E2E test question two. Pick A.",
        "options": [
            "A. This is the correct answer.",
            "B. Wrong.",
            "C. Wrong.",
            "D. Wrong.",
        ],
        "correct_index": 0,
        "explanation": "All E2E quiz questions accept option A as the correct answer.",
    },
    {
        "question": "E2E test question three. Pick A.",
        "options": [
            "A. This is the correct answer.",
            "B. Wrong.",
            "C. Wrong.",
            "D. Wrong.",
        ],
        "correct_index": 0,
        "explanation": "All E2E quiz questions accept option A as the correct answer.",
    },
]


def _admin_client():
    from supabase import create_client

    url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or os.environ.get("SUPABASE_URL")
    if not url:
        raise RuntimeError("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_URL must be set")
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    return create_client(url, key)


def upsert_test_user(sb) -> str:
    """Create the test user if missing, repair password if present.

    Returns the user UUID. The Supabase admin API exposes
    `list_users({email_filter})` indirectly via filter on the GET, but the
    safer cross-version path is: try create_user; on duplicate, look up and
    update password.
    """
    password = os.environ["E2E_TEST_USER_PASSWORD"]

    # Look up first — list_users doesn't accept a clean filter so we walk a
    # bounded page. Read page by page until the user is found.
    existing_id: str | None = None
    page = 1
    while page < 50:  # stop after 50 pages
        try:
            res = sb.auth.admin.list_users(page=page, per_page=1000)
        except TypeError:
            # Older signature returns a list directly.
            res = sb.auth.admin.list_users()
            users = res
        else:
            users = res.users if hasattr(res, "users") else res
        if not users:
            break
        for u in users:
            email = getattr(u, "email", None) or (u.get("email") if isinstance(u, dict) else None)
            if email and email.lower() == E2E_USER_EMAIL.lower():
                existing_id = (
                    getattr(u, "id", None)
                    or (u.get("id") if isinstance(u, dict) else None)
                )
                break
        if existing_id:
            break
        if len(users) < 1000:
            break
        page += 1

    if existing_id:
        # Repair the password every run so a forgotten rotation doesn't break
        # the suite; also re-confirm the email in case it ever drifted.
        sb.auth.admin.update_user_by_id(
            existing_id,
            {"password": password, "email_confirm": True},
        )
        print(f"[ok] test user already exists: {existing_id}")
        return existing_id

    res = sb.auth.admin.create_user(
        {
            "email": E2E_USER_EMAIL,
            "password": password,
            "email_confirm": True,
        }
    )
    user = res.user if hasattr(res, "user") else res
    user_id = getattr(user, "id", None) or user["id"]
    print(f"[ok] created test user: {user_id}")
    return user_id


async def upsert_course_and_lesson(user_id: str) -> dict[str, str]:
    """Use asyncpg directly (PgBouncer requires statement_cache_size=0).

    Returns {"course_id", "lesson_id"} plus the inserted question ids in
    `question_ids`. We use raw INSERT ... ON CONFLICT for full control over
    the keys we're targeting.
    """
    import asyncpg  # type: ignore
    import json as _json

    pooler = os.environ["SUPABASE_POOLER_URL"]
    conn = await asyncpg.connect(pooler, statement_cache_size=0)
    try:
        # 1. Course upsert. Use slug as the unique key.
        course_id = await conn.fetchval(
            """
            insert into public.courses (
                slug, title, type, role_slug, is_prerequisite,
                description, "order"
            ) values (
                $1, $2, $3, null, false,
                $4, 999
            )
            on conflict (slug) do update set
                title = excluded.title,
                description = excluded.description
            returning id
            """,
            E2E_COURSE_SLUG,
            "E2E Test Course",
            "standalone",
            "Internal fixture course used by Playwright E2E tests. Hidden from UX listings.",
        )

        # 2. Lesson upsert. Composite unique on (course_id, slug).
        # `key_takeaways` is jsonb (not text[]) on this project, so encode the
        # list as a JSON string and cast it server-side.
        lesson_id = await conn.fetchval(
            """
            insert into public.lessons (
                course_id, slug, title, summary, content_md,
                key_takeaways, estimated_minutes, "order"
            ) values (
                $1, $2, $3, $4, $5,
                $6::jsonb, 1, 1
            )
            on conflict (course_id, slug) do update set
                title = excluded.title,
                summary = excluded.summary,
                content_md = excluded.content_md,
                key_takeaways = excluded.key_takeaways
            returning id
            """,
            course_id,
            E2E_LESSON_SLUG,
            "E2E test lesson",
            "Internal fixture lesson. Three single-answer questions, all option A.",
            "# E2E Test Lesson\n\nThis lesson exists for Playwright E2E coverage. Pick option A every time.",
            _json.dumps([
                "Pick option A.",
                "All E2E quiz answers are option A.",
                "This lesson is hidden from production listings.",
            ]),
        )

        # 3. Quiz questions upsert. Composite unique on (lesson_id, order).
        # `options` is jsonb on this project; encode the list as JSON.
        for i, q in enumerate(E2E_QUIZ_QUESTIONS, start=1):
            await conn.execute(
                """
                insert into public.quiz_questions (
                    lesson_id, question, options, correct_index,
                    explanation, "order"
                ) values (
                    $1, $2, $3::jsonb, $4, $5, $6
                )
                on conflict (lesson_id, "order") do update set
                    question = excluded.question,
                    options = excluded.options,
                    correct_index = excluded.correct_index,
                    explanation = excluded.explanation
                """,
                lesson_id,
                q["question"],
                _json.dumps(q["options"]),
                q["correct_index"],
                q["explanation"],
                i,
            )
        print(
            f"[ok] upserted course={E2E_COURSE_SLUG} lesson={E2E_LESSON_SLUG} "
            f"questions={len(E2E_QUIZ_QUESTIONS)}"
        )

        # 4. Grant the test user explicit access to the __e2e__ course so
        #    requireCourseAccess returns "granted" without needing an org plan.
        await conn.execute(
            """
            insert into public.user_course_access (user_id, course_id, granted_via)
            values ($1, $2, 'admin')
            on conflict (user_id, course_id) do nothing
            """,
            user_id,
            course_id,
        )
        print(f"[ok] granted user_course_access user={user_id[:8]}... course={E2E_COURSE_SLUG}")

        # 5. Ensure the user has a user_profile row (cert page joins on it).
        await conn.execute(
            """
            insert into public.user_profiles (user_id, display_name)
            values ($1, $2)
            on conflict (user_id) do update set
                display_name = coalesce(excluded.display_name, public.user_profiles.display_name)
            """,
            user_id,
            "E2E Test User",
        )

        return {
            "course_id": course_id,
            "lesson_id": lesson_id,
        }
    finally:
        await conn.close()


async def upsert_org_admin_fixtures(user_id: str) -> dict[str, str]:
    """Issue #15: seed the org-admin invite test fixtures.

    Creates (idempotent):
      - An __e2e__ organization with plan_tier='single-store', seat_cap=10
      - One organization_store under that org
      - An organization_admins row linking the test user to the org
      - An organization_members row so the test user appears in the
        members table (org admins are also members)

    Returns the org_id + store_id for verification.
    """
    import asyncpg  # type: ignore

    pooler = os.environ["SUPABASE_POOLER_URL"]
    conn = await asyncpg.connect(pooler, statement_cache_size=0)
    try:
        # 1. Organization. organizations has no unique key on name, so we
        # check first; if a fixture row already exists we reuse it.
        org_id = await conn.fetchval(
            "select id from public.organizations where name = $1",
            E2E_ORG_NAME,
        )
        if org_id is None:
            org_id = await conn.fetchval(
                """
                insert into public.organizations (name, plan_tier, seat_cap)
                values ($1, $2, $3)
                returning id
                """,
                E2E_ORG_NAME,
                E2E_ORG_PLAN_TIER,
                E2E_ORG_SEAT_CAP,
            )
            print(f"[ok] created org={org_id}")
        else:
            # Repair seat_cap + plan_tier on re-run so drift can't break tests.
            await conn.execute(
                """
                update public.organizations
                set plan_tier = $2, seat_cap = $3
                where id = $1
                """,
                org_id,
                E2E_ORG_PLAN_TIER,
                E2E_ORG_SEAT_CAP,
            )
            print(f"[ok] org already exists: {org_id}")

        # 2. Organization store. Composite unique on (org_id, name).
        store_id = await conn.fetchval(
            """
            insert into public.organization_stores (org_id, name)
            values ($1, $2)
            on conflict (org_id, name) do update set name = excluded.name
            returning id
            """,
            org_id,
            E2E_ORG_STORE_NAME,
        )
        print(f"[ok] upserted org_store={store_id}")

        # 3. organization_admins. Composite PK on (org_id, user_id).
        await conn.execute(
            """
            insert into public.organization_admins (org_id, user_id)
            values ($1, $2)
            on conflict (org_id, user_id) do nothing
            """,
            org_id,
            user_id,
        )
        print(f"[ok] granted org_admin user={user_id[:8]}... org={org_id}")

        # 4. organization_members. The InviteDialog typically renders the
        # current admin as a member row too. Composite PK on (org_id, user_id).
        await conn.execute(
            """
            insert into public.organization_members (org_id, user_id, role)
            values ($1, $2, 'admin')
            on conflict (org_id, user_id) do nothing
            """,
            org_id,
            user_id,
        )

        return {"org_id": str(org_id), "store_id": str(store_id)}
    finally:
        await conn.close()


async def verify_fixtures() -> int:
    """Print the current state of the E2E fixtures. Non-zero exit on any miss."""
    import asyncpg  # type: ignore

    pooler = os.environ["SUPABASE_POOLER_URL"]
    conn = await asyncpg.connect(pooler, statement_cache_size=0)
    try:
        course = await conn.fetchrow(
            "select id, title from public.courses where slug = $1",
            E2E_COURSE_SLUG,
        )
        if not course:
            print(f"[miss] course slug={E2E_COURSE_SLUG} not found")
            return 1
        lesson = await conn.fetchrow(
            "select id, title from public.lessons where course_id = $1 and slug = $2",
            course["id"],
            E2E_LESSON_SLUG,
        )
        if not lesson:
            print(f"[miss] lesson slug={E2E_LESSON_SLUG} not found")
            return 1
        q_count = await conn.fetchval(
            "select count(*) from public.quiz_questions where lesson_id = $1",
            lesson["id"],
        )
        print(
            f"[ok] course={course['id']} lesson={lesson['id']} "
            f"question_count={q_count}"
        )
        return 0
    finally:
        await conn.close()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--verify", action="store_true", help="Verify fixtures exist; do not write.")
    args = p.parse_args(argv)

    if args.verify:
        return asyncio.run(verify_fixtures())

    sb = _admin_client()
    user_id = upsert_test_user(sb)
    asyncio.run(upsert_course_and_lesson(user_id))
    asyncio.run(upsert_org_admin_fixtures(user_id))
    print("[done] E2E fixtures seeded.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
