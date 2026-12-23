-- Phase 30: rich course metadata for premium course landing pages.
--
-- Two-level description model decided 2026-04-25:
--   - description (existing): catalog card copy. ~25-40 words. Conversion-focused.
--   - long_description (new): intro paragraph for the course landing page. ~80-150 words.
--   - outcomes (new): "By the end you'll be able to..." bullets for the landing page.
--   - curriculum_areas (new): syllabus grouped by chapter/area instead of a flat list.
--
-- curriculum_areas shape:
--   [
--     { "area": "Reception",     "lesson_slugs": ["greet-01-...", "greet-02-..."] },
--     { "area": "Consultation",  "lesson_slugs": ["consult-01-...", ...] },
--     ...
--   ]
-- Lesson order within an area follows lesson_slugs[] order.

alter table public.courses
  add column if not exists long_description text,
  add column if not exists outcomes text[] not null default '{}',
  add column if not exists curriculum_areas jsonb not null default '[]'::jsonb;

-- Anon already has SELECT on courses (20260425010000). New columns inherit.
