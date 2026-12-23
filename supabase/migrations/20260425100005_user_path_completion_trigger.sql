-- Mark a course complete when its last lesson passes. A trigger does this, so
-- the rule holds for every writer.

create or replace function public.maybe_mark_path_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  total_lessons int;
  done_lessons int;
  v_course_id uuid;
begin
  if new.completed_at is null then
    return new;
  end if;

  select course_id into v_course_id
    from public.lessons
    where id = new.lesson_id;

  if v_course_id is null then
    return new;
  end if;

  select count(*) into total_lessons
    from public.lessons
    where course_id = v_course_id;

  select count(*) into done_lessons
    from public.user_progress up
    join public.lessons l on l.id = up.lesson_id
    where l.course_id = v_course_id
      and up.user_id = new.user_id
      and up.completed_at is not null
      -- A lesson with a quiz counts only when its quiz is passed.
      and (up.passed or not exists (
        select 1 from public.quiz_questions q
         where q.lesson_id = l.id and q.retired_at is null
      ));

  if done_lessons = total_lessons and total_lessons > 0 then
    insert into public.user_path_completion (user_id, course_id, completed_at)
    values (new.user_id, v_course_id, now())
    on conflict (user_id, course_id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists user_progress_maybe_complete on public.user_progress;
create trigger user_progress_maybe_complete
  after insert or update of completed_at on public.user_progress
  for each row when (new.completed_at is not null)
  execute function public.maybe_mark_path_completion();
