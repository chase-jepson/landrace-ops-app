-- Feature flag for training videos. Off by default.

insert into public.feature_flags (key, value, description)
values (
  'training_videos_enabled',
  to_jsonb(false),
  'When true, Operations Academy lessons render section-paginated training videos with no-skip gating in place of the prose body. Falls back to prose for any lesson without a complete set of lesson_section_videos rows.'
)
on conflict (key) do nothing;
