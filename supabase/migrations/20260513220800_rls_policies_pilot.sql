-- PLA-326: Enable RLS and add Clerk-JWT-keyed policies on the four pilot
-- tables (profiles, applications, payments, dues_payments). Policies
-- mirror the existing api_keys pattern: scope by `org_id` and require a
-- matching profile row for the calling Clerk user.
--
-- `profiles` is the trust root, so its policy is just the org boundary
-- (a nested EXISTS against profiles would be self-referential and is
-- unnecessary — the row itself IS the profile).
--
-- We deliberately do NOT add `FORCE ROW LEVEL SECURITY` — the privileged
-- admin connection (`dbAdmin`) must continue to bypass RLS for webhooks,
-- cron, and system jobs.
--
-- DROP POLICY IF EXISTS ... ; CREATE POLICY ... makes the migration
-- re-runnable.

-- ============================================================================
-- Helper: public.current_org_id()
-- ----------------------------------------------------------------------------
-- Wraps the Clerk-JWT `publicMetadata.orgId` claim so every policy below
-- references it once instead of inlining the cast 20+ times. STABLE because
-- it depends only on the (txn-scoped) JWT claims set by `dbRls.rls()`.
--
-- Lives in `public` (not `auth`) because Supabase no longer grants CREATE on
-- the `auth` schema to the project owner — `auth` is reserved for Supabase
-- internals. `public` is on the default search_path so callers can use the
-- short name `current_org_id()` inside policies.
--
-- The older RLS migrations (api_keys, app_config, dismissed_duplicates,
-- account_merge_logs, page_blocks) still inline the literal; PLA-477 tracks
-- back-porting them to use this helper.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.current_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
$$;

-- ============================================================================
-- profiles
-- ============================================================================
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select" ON profiles;
CREATE POLICY "profiles_select" ON profiles
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
  );

-- Write policies on `profiles` are self-only: a user can only insert/update/
-- delete their OWN profile row. Without the `clerk_user_id = sub` clause an
-- authenticated user in org X could write arbitrary profile rows for org X
-- (including escalating their own role). Admin paths that legitimately need
-- to create/modify other users' profiles must continue to use `dbAdmin`.
-- Broader admin-write policies are out of scope for the pilot and will be
-- designed in PLA-475.
DROP POLICY IF EXISTS "profiles_insert" ON profiles;
CREATE POLICY "profiles_insert" ON profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND clerk_user_id = (auth.jwt() ->> 'sub'::text)
  );

DROP POLICY IF EXISTS "profiles_update" ON profiles;
CREATE POLICY "profiles_update" ON profiles
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND clerk_user_id = (auth.jwt() ->> 'sub'::text)
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND clerk_user_id = (auth.jwt() ->> 'sub'::text)
  );

DROP POLICY IF EXISTS "profiles_delete" ON profiles;
CREATE POLICY "profiles_delete" ON profiles
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND clerk_user_id = (auth.jwt() ->> 'sub'::text)
  );

-- ============================================================================
-- applications
-- ============================================================================
ALTER TABLE applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "applications_select" ON applications;
CREATE POLICY "applications_select" ON applications
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = applications.org_id
    )
  );

DROP POLICY IF EXISTS "applications_insert" ON applications;
CREATE POLICY "applications_insert" ON applications
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = applications.org_id
    )
  );

DROP POLICY IF EXISTS "applications_update" ON applications;
CREATE POLICY "applications_update" ON applications
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = applications.org_id
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = applications.org_id
    )
  );

DROP POLICY IF EXISTS "applications_delete" ON applications;
CREATE POLICY "applications_delete" ON applications
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = applications.org_id
    )
  );

-- ============================================================================
-- payments
-- ============================================================================
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payments_select" ON payments;
CREATE POLICY "payments_select" ON payments
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = payments.org_id
    )
  );

DROP POLICY IF EXISTS "payments_insert" ON payments;
CREATE POLICY "payments_insert" ON payments
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = payments.org_id
    )
  );

DROP POLICY IF EXISTS "payments_update" ON payments;
CREATE POLICY "payments_update" ON payments
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = payments.org_id
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = payments.org_id
    )
  );

DROP POLICY IF EXISTS "payments_delete" ON payments;
CREATE POLICY "payments_delete" ON payments
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = payments.org_id
    )
  );

-- ============================================================================
-- dues_payments
-- ============================================================================
ALTER TABLE dues_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dues_payments_select" ON dues_payments;
CREATE POLICY "dues_payments_select" ON dues_payments
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = dues_payments.org_id
    )
  );

DROP POLICY IF EXISTS "dues_payments_insert" ON dues_payments;
CREATE POLICY "dues_payments_insert" ON dues_payments
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = dues_payments.org_id
    )
  );

DROP POLICY IF EXISTS "dues_payments_update" ON dues_payments;
CREATE POLICY "dues_payments_update" ON dues_payments
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = dues_payments.org_id
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = dues_payments.org_id
    )
  );

DROP POLICY IF EXISTS "dues_payments_delete" ON dues_payments;
CREATE POLICY "dues_payments_delete" ON dues_payments
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = dues_payments.org_id
    )
  );
