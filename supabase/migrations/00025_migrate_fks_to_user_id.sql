-- Migrate all foreign keys from member_id to user_id (auth.users)
-- This updates applications, payments, shift_signups, document_signatures, and document_reminders

-- ============================================================================
-- FIRST: Drop all RLS policies that reference member_id columns
-- (Must happen before dropping the columns)
-- ============================================================================

-- Applications policies
DROP POLICY IF EXISTS "applications_read_own" ON applications;
DROP POLICY IF EXISTS "applications_insert_own" ON applications;
DROP POLICY IF EXISTS "applications_admin" ON applications;

-- Payments policies
DROP POLICY IF EXISTS "payments_read_own" ON payments;
DROP POLICY IF EXISTS "payments_admin" ON payments;

-- Shift signups policies
DROP POLICY IF EXISTS "shift_signups_read" ON shift_signups;
DROP POLICY IF EXISTS "shift_signups_own" ON shift_signups;
DROP POLICY IF EXISTS "shift_signups_delete_own" ON shift_signups;
DROP POLICY IF EXISTS "shift_signups_admin" ON shift_signups;

-- Document signatures policies
DROP POLICY IF EXISTS "document_signatures_read" ON document_signatures;
DROP POLICY IF EXISTS "document_signatures_insert" ON document_signatures;
DROP POLICY IF EXISTS "document_signatures_admin" ON document_signatures;

-- Document reminders policies
DROP POLICY IF EXISTS "document_reminders_admin" ON document_reminders;

-- Shelters policies
DROP POLICY IF EXISTS "shelters_read" ON shelters;
DROP POLICY IF EXISTS "shelters_owner" ON shelters;
DROP POLICY IF EXISTS "shelters_insert" ON shelters;
DROP POLICY IF EXISTS "shelters_admin" ON shelters;

-- Shelter assignments policies
DROP POLICY IF EXISTS "shelter_assignments_read" ON shelter_assignments;
DROP POLICY IF EXISTS "shelter_assignments_admin" ON shelter_assignments;

-- Camp history policies
DROP POLICY IF EXISTS "camp_history_read" ON camp_history;
DROP POLICY IF EXISTS "camp_history_own" ON camp_history;
DROP POLICY IF EXISTS "camp_history_admin" ON camp_history;

-- Email logs policies
DROP POLICY IF EXISTS "email_logs_read_own" ON email_logs;
DROP POLICY IF EXISTS "email_logs_admin" ON email_logs;

-- ============================================================================
-- APPLICATIONS TABLE
-- ============================================================================

-- Add new user_id columns
ALTER TABLE applications ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE applications ADD COLUMN referred_by_user_id UUID REFERENCES auth.users(id);
ALTER TABLE applications ADD COLUMN reviewed_by_user_id UUID REFERENCES auth.users(id);
ALTER TABLE applications ADD COLUMN decision_made_by_user_id UUID REFERENCES auth.users(id);

-- Migrate data from member_id columns to user_id columns
UPDATE applications a SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = a.member_id
);

UPDATE applications a SET referred_by_user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = a.referred_by_member_id
) WHERE referred_by_member_id IS NOT NULL;

UPDATE applications a SET reviewed_by_user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = a.reviewed_by
) WHERE reviewed_by IS NOT NULL;

UPDATE applications a SET decision_made_by_user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = a.decision_made_by
) WHERE decision_made_by IS NOT NULL;

-- Drop old indexes
DROP INDEX IF EXISTS idx_applications_member;
DROP INDEX IF EXISTS idx_applications_referred_by;
DROP INDEX IF EXISTS idx_applications_draft;  -- Added in 00021, references member_id

-- Drop old member_id columns
ALTER TABLE applications DROP COLUMN member_id;
ALTER TABLE applications DROP COLUMN referred_by_member_id;
ALTER TABLE applications DROP COLUMN reviewed_by;
ALTER TABLE applications DROP COLUMN decision_made_by;

-- Make user_id NOT NULL (all applications should have a user)
ALTER TABLE applications ALTER COLUMN user_id SET NOT NULL;

-- Rename unique constraint (user_id, year instead of member_id, year)
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_member_id_year_key;
ALTER TABLE applications ADD CONSTRAINT applications_user_id_year_key UNIQUE (user_id, year);

-- Create new indexes
CREATE INDEX idx_applications_user ON applications(user_id);
CREATE INDEX idx_applications_referred_by ON applications(referred_by_user_id);
CREATE INDEX idx_applications_draft ON applications(user_id) WHERE status = 'draft';

-- ============================================================================
-- PAYMENTS TABLE
-- ============================================================================

-- Add new user_id column
ALTER TABLE payments ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Migrate data (user_id can be null for unmatched payments)
UPDATE payments p SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = p.member_id
);

-- Drop old index and column
DROP INDEX IF EXISTS idx_payments_member;
ALTER TABLE payments DROP COLUMN member_id;

-- Create new index
CREATE INDEX idx_payments_user ON payments(user_id);

-- ============================================================================
-- SHIFT_SIGNUPS TABLE
-- ============================================================================

-- Add new user_id columns
ALTER TABLE shift_signups ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE shift_signups ADD COLUMN signed_up_by_user_id UUID REFERENCES auth.users(id);

-- Migrate data
UPDATE shift_signups s SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = s.member_id
);

UPDATE shift_signups s SET signed_up_by_user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = s.signed_up_by
) WHERE signed_up_by IS NOT NULL;

-- Drop old index
DROP INDEX IF EXISTS idx_shift_signups_member;

-- Drop old columns
ALTER TABLE shift_signups DROP COLUMN member_id;
ALTER TABLE shift_signups DROP COLUMN signed_up_by;

-- Make user_id NOT NULL
ALTER TABLE shift_signups ALTER COLUMN user_id SET NOT NULL;

-- Update unique constraint
ALTER TABLE shift_signups DROP CONSTRAINT IF EXISTS shift_signups_shift_id_member_id_key;
ALTER TABLE shift_signups ADD CONSTRAINT shift_signups_shift_id_user_id_key UNIQUE (shift_id, user_id);

-- Create new index
CREATE INDEX idx_shift_signups_user ON shift_signups(user_id);

-- ============================================================================
-- DOCUMENT_SIGNATURES TABLE
-- ============================================================================

-- Add new user_id column
ALTER TABLE document_signatures ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- Migrate data
UPDATE document_signatures d SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = d.member_id
);

-- Drop old index
DROP INDEX IF EXISTS idx_document_signatures_member;

-- Drop old column
ALTER TABLE document_signatures DROP COLUMN member_id;

-- Make user_id NOT NULL
ALTER TABLE document_signatures ALTER COLUMN user_id SET NOT NULL;

-- Update unique constraint
ALTER TABLE document_signatures DROP CONSTRAINT IF EXISTS document_signatures_document_id_member_id_key;
ALTER TABLE document_signatures ADD CONSTRAINT document_signatures_document_id_user_id_key UNIQUE (document_id, user_id);

-- Create new index
CREATE INDEX idx_document_signatures_user ON document_signatures(user_id);

-- ============================================================================
-- DOCUMENT_REMINDERS TABLE
-- ============================================================================

-- Add new user_id column
ALTER TABLE document_reminders ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- Migrate data
UPDATE document_reminders d SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = d.member_id
);

-- Drop old index
DROP INDEX IF EXISTS idx_document_reminders_member;

-- Drop old column
ALTER TABLE document_reminders DROP COLUMN member_id;

-- Make user_id NOT NULL
ALTER TABLE document_reminders ALTER COLUMN user_id SET NOT NULL;

-- Create new index
CREATE INDEX idx_document_reminders_user ON document_reminders(user_id);

-- ============================================================================
-- SHELTERS TABLE
-- ============================================================================

-- Add new owner_user_id column
ALTER TABLE shelters ADD COLUMN owner_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- Migrate data
UPDATE shelters s SET owner_user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = s.owner_member_id
);

-- Drop old index
DROP INDEX IF EXISTS idx_shelters_owner;

-- Drop old column
ALTER TABLE shelters DROP COLUMN owner_member_id;

-- Make owner_user_id NOT NULL
ALTER TABLE shelters ALTER COLUMN owner_user_id SET NOT NULL;

-- Create new index
CREATE INDEX idx_shelters_owner ON shelters(owner_user_id);

-- ============================================================================
-- SHELTER_ASSIGNMENTS TABLE
-- ============================================================================

-- Add new user_id column
ALTER TABLE shelter_assignments ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- Migrate data
UPDATE shelter_assignments s SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = s.member_id
);

-- Drop old index
DROP INDEX IF EXISTS idx_shelter_assignments_member;

-- Drop old column
ALTER TABLE shelter_assignments DROP COLUMN member_id;

-- Make user_id NOT NULL
ALTER TABLE shelter_assignments ALTER COLUMN user_id SET NOT NULL;

-- Update unique constraint
ALTER TABLE shelter_assignments DROP CONSTRAINT IF EXISTS shelter_assignments_shelter_id_member_id_key;
ALTER TABLE shelter_assignments ADD CONSTRAINT shelter_assignments_shelter_id_user_id_key UNIQUE (shelter_id, user_id);

-- Create new index
CREATE INDEX idx_shelter_assignments_user ON shelter_assignments(user_id);

-- ============================================================================
-- EMAIL_LOGS TABLE
-- ============================================================================

-- Add new user_id column
ALTER TABLE email_logs ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Migrate data (user_id can be null)
UPDATE email_logs e SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = e.member_id
);

-- Drop old index
DROP INDEX IF EXISTS idx_email_logs_member;

-- Drop old column
ALTER TABLE email_logs DROP COLUMN member_id;

-- Create new index
CREATE INDEX idx_email_logs_user ON email_logs(user_id);

-- ============================================================================
-- CAMP_HISTORY TABLE
-- ============================================================================

-- Add new user_id column
ALTER TABLE camp_history ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- Migrate data
UPDATE camp_history c SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = c.member_id
);

-- Drop old index
DROP INDEX IF EXISTS idx_camp_history_member;

-- Drop old column
ALTER TABLE camp_history DROP COLUMN member_id;

-- Make user_id NOT NULL
ALTER TABLE camp_history ALTER COLUMN user_id SET NOT NULL;

-- Create new index
CREATE INDEX idx_camp_history_user ON camp_history(user_id);
