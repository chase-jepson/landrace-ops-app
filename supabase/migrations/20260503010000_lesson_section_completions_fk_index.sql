-- Index for the section-completion foreign key.

CREATE INDEX IF NOT EXISTS lesson_section_completions_slug_pair_idx
  ON public.lesson_section_completions (lesson_slug, section_slug);
