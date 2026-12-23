-- Phase 30.1 - Wave 0 - user_course_access entitlements table.
--
-- Notes:
--   - Composite PK (user_id, course_id) prevents duplicate grants per user-course pair.
--   - granted_via tracks the entitlement source for audit + future analytics.
--   - stripe_session_id is nullable (admin/migration grants have no Stripe linkage)
--     but unique-when-present so a single Stripe session cannot mint duplicate rows.
--   - No BEGIN/COMMIT (db push wraps each file in a transaction).

create table if not exists public.user_course_access (
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  granted_via text not null check (granted_via in ('stripe','admin','migration','org_grant')),
  granted_at timestamptz not null default now(),
  stripe_session_id text,
  primary key (user_id, course_id)
);

create index if not exists idx_user_course_access_user
  on public.user_course_access(user_id);

create unique index if not exists idx_user_course_access_session
  on public.user_course_access(stripe_session_id)
  where stripe_session_id is not null;
