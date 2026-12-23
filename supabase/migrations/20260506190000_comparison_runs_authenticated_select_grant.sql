-- Signed-in users can read the report-list columns of their own runs. The
-- server sends everything else.

grant select (
    id,
    user_id,
    home_dispensary_id,
    status,
    tier,
    created_at,
    completed_at,
    pdf_url
) on public.comparison_runs to authenticated;
