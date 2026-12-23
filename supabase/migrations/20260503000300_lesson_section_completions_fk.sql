-- A completed section must exist in the video catalog.
-- The migration stops if existing rows do not match.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.lesson_section_completions c
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.lesson_section_videos v
      WHERE v.lesson_slug = c.lesson_slug
        AND v.section_slug = c.section_slug
    )
  ) THEN
    RAISE EXCEPTION
      'lesson_section_completions has rows whose (lesson_slug, section_slug) pair does not exist in lesson_section_videos. Manual cleanup required before applying this migration.';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'lesson_section_completions_slug_fk'
      AND conrelid = 'public.lesson_section_completions'::regclass
  ) THEN
    ALTER TABLE public.lesson_section_completions
      ADD CONSTRAINT lesson_section_completions_slug_fk
      FOREIGN KEY (lesson_slug, section_slug)
      REFERENCES public.lesson_section_videos (lesson_slug, section_slug)
      ON DELETE CASCADE;
  END IF;
END $$;
