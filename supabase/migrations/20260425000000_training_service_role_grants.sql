-- Let service_role write the training content tables.

grant select, insert, update, delete on public.courses to service_role;
grant select, insert, update, delete on public.lessons to service_role;
grant select, insert, update, delete on public.quiz_questions to service_role;
grant select, insert, update, delete on public.user_progress to service_role;
grant select, insert, update, delete on public.user_quiz_attempts to service_role;
grant select, insert, update, delete on public.user_path_completion to service_role;
