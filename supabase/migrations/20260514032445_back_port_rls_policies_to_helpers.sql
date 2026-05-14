-- PLA-477: Back-port legacy RLS policies to use the SQL helpers defined in
-- PLA-326 (`public.current_org_id()` lives in
-- `20260513220800_rls_policies_pilot.sql`). Also add a sibling helper
-- `public.current_clerk_user_id()` for `(auth.jwt() ->> 'sub'::text)`,
-- duplicated even more widely than the org_id literal.
--
-- This migration **DROP POLICY IF EXISTS + CREATE POLICY** for each policy
-- so it's re-runnable and the policy bodies become readable. Semantics are
-- preserved exactly — only the JSON-path expressions are substituted.
--
-- Tables covered (7 policies total):
--   api_keys              — 3 policies (super_admin gate)
--   app_config            — 3 policies (super_admin gate on writes)
--   page_blocks           — 1 policy (page_blocks_read_org; global stays as-is)
--
-- NOT covered (pre-existing schema drift — tracked separately):
--   dismissed_duplicates  — `org_id` column does not exist on prod despite
--   account_merge_logs       remote_schema.sql defining it. The existing
--                            policies reference the missing column and would
--                            fail when fired. Fix is a separate issue
--                            (schema reconciliation, not policy dedup).

-- ============================================================================
-- Helper: public.current_clerk_user_id()
-- ----------------------------------------------------------------------------
-- Wraps the Clerk-JWT `sub` claim so policies don't repeat the inline cast.
-- STABLE for the same reason as `public.current_org_id()`: depends only on
-- the txn-scoped JWT claims set by `dbRls.rls()`.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.current_clerk_user_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT auth.jwt() ->> 'sub'::text
$$;

-- ============================================================================
-- api_keys
-- ============================================================================
DROP POLICY IF EXISTS "api_keys_select" ON api_keys;
CREATE POLICY "api_keys_select" ON api_keys
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = public.current_clerk_user_id()
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "api_keys_insert" ON api_keys;
CREATE POLICY "api_keys_insert" ON api_keys
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = public.current_clerk_user_id()
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "api_keys_update" ON api_keys;
CREATE POLICY "api_keys_update" ON api_keys
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = public.current_clerk_user_id()
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = public.current_clerk_user_id()
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  );

-- ============================================================================
-- app_config
-- ============================================================================
DROP POLICY IF EXISTS "app_config_select" ON app_config;
CREATE POLICY "app_config_select" ON app_config
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
  );

DROP POLICY IF EXISTS "app_config_update" ON app_config;
CREATE POLICY "app_config_update" ON app_config
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = public.current_clerk_user_id()
        AND p.org_id = app_config.org_id
        AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "app_config_insert" ON app_config;
CREATE POLICY "app_config_insert" ON app_config
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = public.current_clerk_user_id()
        AND p.org_id = app_config.org_id
        AND p.role = 'super_admin'
    )
  );

-- ============================================================================
-- page_blocks
-- ----------------------------------------------------------------------------
-- page_blocks_read_global is untouched — it has no JWT reference (it checks
-- `org_id IS NULL` only) and applies to public + authenticated reads.
-- ============================================================================
DROP POLICY IF EXISTS "page_blocks_read_org" ON page_blocks;
CREATE POLICY "page_blocks_read_org" ON page_blocks
  FOR SELECT TO authenticated
  USING (
    org_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = public.current_clerk_user_id()
        AND p.org_id = page_blocks.org_id
    )
  );

-- dismissed_duplicates + account_merge_logs intentionally not back-ported here
-- (see header comment). Their RLS policies have pre-existing schema drift
-- that needs a separate reconciliation pass.
