-- Update RLS policies for user-centric model
-- Now uses auth.uid() directly instead of get_current_member_id()

-- Enable RLS on new tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE discounts_applied ENABLE ROW LEVEL SECURITY;

-- Update is_admin() function to use profiles instead of members
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role = 'admin'
  )
$$ LANGUAGE sql SECURITY DEFINER;

-- Drop old get_current_member_id() - no longer needed
DROP FUNCTION IF EXISTS get_current_member_id();

-- ============================================================================
-- PROFILES TABLE (new)
-- ============================================================================

-- Users can read their own profile
CREATE POLICY "profiles_read_own" ON profiles FOR SELECT
  USING (id = auth.uid() OR is_admin());

-- Users can update their own profile
CREATE POLICY "profiles_update_own" ON profiles FOR UPDATE
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Admins can do everything
CREATE POLICY "profiles_admin" ON profiles FOR ALL USING (is_admin());

-- Profile insert happens via trigger, but allow for edge cases
CREATE POLICY "profiles_insert_self" ON profiles FOR INSERT
  WITH CHECK (id = auth.uid());

-- ============================================================================
-- FEE_ASSIGNMENTS TABLE (new)
-- ============================================================================

-- Users can read their own fee assignments
CREATE POLICY "fee_assignments_read_own" ON fee_assignments FOR SELECT
  USING (user_id = auth.uid() OR is_admin());

-- Only admins can manage fee assignments
CREATE POLICY "fee_assignments_admin" ON fee_assignments FOR ALL USING (is_admin());

-- ============================================================================
-- DISCOUNTS_APPLIED TABLE (new)
-- ============================================================================

-- Users can read their own discount applications
CREATE POLICY "discounts_applied_read_own" ON discounts_applied FOR SELECT
  USING (user_id = auth.uid() OR is_admin());

-- Only admins can manage discount applications
CREATE POLICY "discounts_applied_admin" ON discounts_applied FOR ALL USING (is_admin());

-- ============================================================================
-- UPDATE EXISTING POLICIES - Drop old, create new with user_id
-- ============================================================================

-- Members table policies (no longer needed - table is backup)
DROP POLICY IF EXISTS "members_read_own" ON members_backup;
DROP POLICY IF EXISTS "members_update_own" ON members_backup;
DROP POLICY IF EXISTS "members_admin" ON members_backup;
DROP POLICY IF EXISTS "members_insert" ON members_backup;

-- Applications: update to use user_id
DROP POLICY IF EXISTS "applications_read_own" ON applications;
DROP POLICY IF EXISTS "applications_insert_own" ON applications;
DROP POLICY IF EXISTS "applications_admin" ON applications;

CREATE POLICY "applications_read_own" ON applications FOR SELECT
  USING (user_id = auth.uid() OR is_admin());
CREATE POLICY "applications_insert_own" ON applications FOR INSERT
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "applications_update_own" ON applications FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "applications_admin" ON applications FOR ALL USING (is_admin());

-- Payments: update to use user_id
DROP POLICY IF EXISTS "payments_read_own" ON payments;
DROP POLICY IF EXISTS "payments_admin" ON payments;

CREATE POLICY "payments_read_own" ON payments FOR SELECT
  USING (user_id = auth.uid() OR is_admin());
CREATE POLICY "payments_admin" ON payments FOR ALL USING (is_admin());

-- Shelters: update to use owner_user_id
DROP POLICY IF EXISTS "shelters_read" ON shelters;
DROP POLICY IF EXISTS "shelters_owner" ON shelters;
DROP POLICY IF EXISTS "shelters_insert" ON shelters;
DROP POLICY IF EXISTS "shelters_admin" ON shelters;

CREATE POLICY "shelters_read" ON shelters FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "shelters_owner" ON shelters FOR UPDATE
  USING (owner_user_id = auth.uid());
CREATE POLICY "shelters_insert" ON shelters FOR INSERT
  WITH CHECK (owner_user_id = auth.uid() OR is_admin());
CREATE POLICY "shelters_admin" ON shelters FOR ALL USING (is_admin());

-- Shelter assignments: update to use user_id
DROP POLICY IF EXISTS "shelter_assignments_read" ON shelter_assignments;
DROP POLICY IF EXISTS "shelter_assignments_admin" ON shelter_assignments;

CREATE POLICY "shelter_assignments_read" ON shelter_assignments FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "shelter_assignments_admin" ON shelter_assignments FOR ALL USING (is_admin());

-- Shift signups: update to use user_id
DROP POLICY IF EXISTS "shift_signups_read" ON shift_signups;
DROP POLICY IF EXISTS "shift_signups_own" ON shift_signups;
DROP POLICY IF EXISTS "shift_signups_delete_own" ON shift_signups;
DROP POLICY IF EXISTS "shift_signups_admin" ON shift_signups;

CREATE POLICY "shift_signups_read" ON shift_signups FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "shift_signups_own" ON shift_signups FOR INSERT
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "shift_signups_delete_own" ON shift_signups FOR DELETE
  USING (user_id = auth.uid());
CREATE POLICY "shift_signups_admin" ON shift_signups FOR ALL USING (is_admin());

-- Add policy to prevent anonymous users from signing up for shifts
CREATE POLICY "shift_signups_no_anonymous" ON shift_signups FOR INSERT
  WITH CHECK (
    NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );

-- Document signatures: update to use user_id
DROP POLICY IF EXISTS "document_signatures_read" ON document_signatures;
DROP POLICY IF EXISTS "document_signatures_insert" ON document_signatures;
DROP POLICY IF EXISTS "document_signatures_admin" ON document_signatures;

CREATE POLICY "document_signatures_read" ON document_signatures FOR SELECT
  USING (user_id = auth.uid() OR is_admin());
CREATE POLICY "document_signatures_insert" ON document_signatures FOR INSERT
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "document_signatures_admin" ON document_signatures FOR ALL USING (is_admin());

-- Camp history: update to use user_id
DROP POLICY IF EXISTS "camp_history_read" ON camp_history;
DROP POLICY IF EXISTS "camp_history_own" ON camp_history;
DROP POLICY IF EXISTS "camp_history_admin" ON camp_history;

CREATE POLICY "camp_history_read" ON camp_history FOR SELECT
  USING (user_id = auth.uid() OR is_admin());
CREATE POLICY "camp_history_own" ON camp_history FOR ALL
  USING (user_id = auth.uid());
CREATE POLICY "camp_history_admin" ON camp_history FOR ALL USING (is_admin());

-- Email logs: update to use user_id
DROP POLICY IF EXISTS "email_logs_read_own" ON email_logs;
DROP POLICY IF EXISTS "email_logs_admin" ON email_logs;

CREATE POLICY "email_logs_read_own" ON email_logs FOR SELECT
  USING (user_id = auth.uid() OR is_admin());
CREATE POLICY "email_logs_admin" ON email_logs FOR ALL USING (is_admin());

-- ============================================================================
-- RECREATE VIEWS WITH NEW SCHEMA
-- ============================================================================

-- View for user shift eligibility based on arrival/departure (replaces member_shift_eligibility)
CREATE OR REPLACE VIEW user_shift_eligibility AS
SELECT
  p.id AS user_id,
  s.id AS shift_id,
  s.shift_date,
  CASE
    WHEN p.arrival_date IS NULL OR p.departure_date IS NULL THEN false
    WHEN s.shift_date >= p.arrival_date AND s.shift_date <= p.departure_date THEN true
    ELSE false
  END AS is_eligible,
  CASE
    WHEN p.is_build_week = true AND s.shift_date < '2026-08-25' THEN true
    ELSE false
  END AS is_build_week_shift
FROM profiles p
CROSS JOIN shifts s
WHERE p.status = 'active';
