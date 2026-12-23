-- Users can edit their own profile, but not their role.

BEGIN;

DROP POLICY IF EXISTS "users can update own profile" ON public.user_profiles;
CREATE POLICY "users can update own profile"
  ON public.user_profiles FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND role IS NOT DISTINCT FROM (
      SELECT role FROM public.user_profiles WHERE user_id = (SELECT auth.uid())
    )
  );

REVOKE UPDATE (role) ON public.user_profiles FROM authenticated;

DROP POLICY IF EXISTS "users can insert own profile" ON public.user_profiles;
CREATE POLICY "users can insert own profile"
  ON public.user_profiles FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (role IS NULL OR role = 'user')
  );

COMMIT;
