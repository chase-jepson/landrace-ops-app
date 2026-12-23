-- Issue #355: course publish gate.
--
-- Adds an `is_live` flag so a course can exist in the DB (rows + lessons +
-- content seeded, QA in progress) while staying hidden from the public
-- Operations Academy, the homepage stat counts, and matrix views. The
-- homepage course-grid (the Academy "act") deliberately shows ALL courses
-- and badges the non-live ones as "coming soon", so operators see the
-- roadmap.
--
-- Default `true`: every existing course is live, and any course seeded the
-- normal (lesson-driven) way is live unless explicitly held back. The
-- content-pipeline runbook's final publish step flips this to true once a
-- course's content is fully seeded and reviewed.
--
-- Display-only flag: `courses` already grants anon SELECT with qual=true, so
-- this is not a security boundary and needs no RLS change. Filtering happens
-- in the query layer (listCoursesWithStats / homepage stats).

alter table public.courses
  add column if not exists is_live boolean not null default true;

comment on column public.courses.is_live is
  'When false, the course is hidden from the public Academy, stat counts, and '
  'matrix views but still appears (badged "coming soon") on the homepage '
  'course grid. Flipped to true as the final step of the content pipeline.';
