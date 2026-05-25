-- PLA-641: Move RLS identity checks from legacy Clerk IDs to Supabase Auth IDs.

DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
CREATE POLICY "profiles_insert" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND supabase_user_id = public.current_supabase_user_id()
  );

DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
CREATE POLICY "profiles_update" ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND supabase_user_id = public.current_supabase_user_id()
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND supabase_user_id = public.current_supabase_user_id()
  );

DROP POLICY IF EXISTS "profiles_delete" ON public.profiles;
CREATE POLICY "profiles_delete" ON public.profiles
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND supabase_user_id = public.current_supabase_user_id()
  );

DROP POLICY IF EXISTS "applications_select" ON public.applications;
CREATE POLICY "applications_select" ON public.applications
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = applications.org_id
    )
  );

DROP POLICY IF EXISTS "applications_insert" ON public.applications;
CREATE POLICY "applications_insert" ON public.applications
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = applications.org_id
    )
  );

DROP POLICY IF EXISTS "applications_update" ON public.applications;
CREATE POLICY "applications_update" ON public.applications
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = applications.org_id
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = applications.org_id
    )
  );

DROP POLICY IF EXISTS "applications_delete" ON public.applications;
CREATE POLICY "applications_delete" ON public.applications
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = applications.org_id
    )
  );

DROP POLICY IF EXISTS "payments_select" ON public.payments;
CREATE POLICY "payments_select" ON public.payments
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = payments.org_id
    )
  );

DROP POLICY IF EXISTS "payments_insert" ON public.payments;
CREATE POLICY "payments_insert" ON public.payments
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = payments.org_id
    )
  );

DROP POLICY IF EXISTS "payments_update" ON public.payments;
CREATE POLICY "payments_update" ON public.payments
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = payments.org_id
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = payments.org_id
    )
  );

DROP POLICY IF EXISTS "payments_delete" ON public.payments;
CREATE POLICY "payments_delete" ON public.payments
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = payments.org_id
    )
  );

DROP POLICY IF EXISTS "dues_payments_select" ON public.dues_payments;
CREATE POLICY "dues_payments_select" ON public.dues_payments
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_payments.org_id
    )
  );

DROP POLICY IF EXISTS "dues_payments_insert" ON public.dues_payments;
CREATE POLICY "dues_payments_insert" ON public.dues_payments
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_payments.org_id
    )
  );

DROP POLICY IF EXISTS "dues_payments_update" ON public.dues_payments;
CREATE POLICY "dues_payments_update" ON public.dues_payments
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_payments.org_id
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_payments.org_id
    )
  );

DROP POLICY IF EXISTS "dues_payments_delete" ON public.dues_payments;
CREATE POLICY "dues_payments_delete" ON public.dues_payments
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_payments.org_id
    )
  );

DROP POLICY IF EXISTS "api_keys_select" ON public.api_keys;
CREATE POLICY "api_keys_select" ON public.api_keys
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "api_keys_insert" ON public.api_keys;
CREATE POLICY "api_keys_insert" ON public.api_keys
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "api_keys_update" ON public.api_keys;
CREATE POLICY "api_keys_update" ON public.api_keys
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "app_config_update" ON public.app_config;
CREATE POLICY "app_config_update" ON public.app_config
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = app_config.org_id
        AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "app_config_insert" ON public.app_config;
CREATE POLICY "app_config_insert" ON public.app_config
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = app_config.org_id
        AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "page_blocks_read_org" ON public.page_blocks;
CREATE POLICY "page_blocks_read_org" ON public.page_blocks
  FOR SELECT TO authenticated
  USING (
    org_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = page_blocks.org_id
    )
  );

COMMENT ON FUNCTION public.current_clerk_user_id() IS
  'Legacy helper retained for pre-Supabase-auth historical policies only. New policies should use public.current_supabase_user_id().';
