-- Pick 10 quiz questions for a retake. Questions that the user has not yet
-- answered correctly come first. Later migrations replace this version.

create or replace function public.get_retake_questions(
  p_user_id uuid,
  p_lesson_id uuid
) returns table (question_id uuid)
language sql
security definer
set search_path = public
as $$
  with pool as (
    select id
      from public.quiz_questions
     where lesson_id = p_lesson_id
       and retired_at is null
  ),
  user_history as (
    select
      uqa.question_id,
      max(uqa.attempted_at) as last_seen,
      bool_or(uqa.is_correct) as ever_correct
    from public.user_quiz_attempts uqa
    where uqa.user_id = p_user_id
      and uqa.lesson_id = p_lesson_id
    group by uqa.question_id
  ),
  ranked as (
    select
      p.id as qid,
      case when uh.ever_correct is true then 2 else 1 end as rank_bucket,
      coalesce(uh.last_seen, '1970-01-01'::timestamptz) as last_seen
    from pool p
    left join user_history uh on uh.question_id = p.id
  )
  select qid
    from ranked
   order by rank_bucket asc, last_seen asc, random()
   limit 10;
$$;

revoke all on function public.get_retake_questions(uuid, uuid) from public;
grant execute on function public.get_retake_questions(uuid, uuid) to authenticated;
