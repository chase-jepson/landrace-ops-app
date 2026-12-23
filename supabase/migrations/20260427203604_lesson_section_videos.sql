-- Catalog of generated training videos. One row per (lesson_slug, section_slug).
-- The files are in a private bucket. Each key is <course>/<lesson>/<file>, and
-- the web app turns it into a signed link. Writes are service-role only.

create table if not exists public.lesson_section_videos (
  id uuid primary key default gen_random_uuid(),
  course_slug text not null,
  lesson_slug text not null,
  section_slug text not null,
  section_index int not null,
  section_heading text not null,
  takeaways text[] not null,
  slide_bullets text[] not null,
  video_key text not null check (video_key ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.mp4$'),
  captions_key text not null check (captions_key ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.vtt$'),
  poster_key text not null check (poster_key ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.(webp|png|jpg)$'),
  duration_ms int not null,
  content_hash text not null,
  voice text not null default 'alloy',
  generated_at timestamptz not null default now(),
  unique (lesson_slug, section_slug)
);

create index if not exists lesson_section_videos_by_course_lesson
  on public.lesson_section_videos (course_slug, lesson_slug, section_index);

alter table public.lesson_section_videos enable row level security;

create policy "lesson_section_videos read signed in"
  on public.lesson_section_videos for select to authenticated
  using (true);
