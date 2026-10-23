-- Fix FK references to point to profiles instead of auth.users
-- This allows Supabase's query builder to infer relationships correctly

-- Applications table
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_user_id_fkey;
ALTER TABLE applications ADD CONSTRAINT applications_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_referred_by_user_id_fkey;
ALTER TABLE applications ADD CONSTRAINT applications_referred_by_user_id_fkey
  FOREIGN KEY (referred_by_user_id) REFERENCES profiles(id) ON DELETE SET NULL;

ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_reviewed_by_user_id_fkey;
ALTER TABLE applications ADD CONSTRAINT applications_reviewed_by_user_id_fkey
  FOREIGN KEY (reviewed_by_user_id) REFERENCES profiles(id) ON DELETE SET NULL;

ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_decision_made_by_user_id_fkey;
ALTER TABLE applications ADD CONSTRAINT applications_decision_made_by_user_id_fkey
  FOREIGN KEY (decision_made_by_user_id) REFERENCES profiles(id) ON DELETE SET NULL;

-- Payments table
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_user_id_fkey;
ALTER TABLE payments ADD CONSTRAINT payments_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

-- Shift signups table
ALTER TABLE shift_signups DROP CONSTRAINT IF EXISTS shift_signups_user_id_fkey;
ALTER TABLE shift_signups ADD CONSTRAINT shift_signups_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE shift_signups DROP CONSTRAINT IF EXISTS shift_signups_signed_up_by_user_id_fkey;
ALTER TABLE shift_signups ADD CONSTRAINT shift_signups_signed_up_by_user_id_fkey
  FOREIGN KEY (signed_up_by_user_id) REFERENCES profiles(id) ON DELETE SET NULL;

-- Document signatures table
ALTER TABLE document_signatures DROP CONSTRAINT IF EXISTS document_signatures_user_id_fkey;
ALTER TABLE document_signatures ADD CONSTRAINT document_signatures_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

-- Document reminders table
ALTER TABLE document_reminders DROP CONSTRAINT IF EXISTS document_reminders_user_id_fkey;
ALTER TABLE document_reminders ADD CONSTRAINT document_reminders_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

-- Shelters table
ALTER TABLE shelters DROP CONSTRAINT IF EXISTS shelters_owner_user_id_fkey;
ALTER TABLE shelters ADD CONSTRAINT shelters_owner_user_id_fkey
  FOREIGN KEY (owner_user_id) REFERENCES profiles(id) ON DELETE SET NULL;

-- Shelter assignments table
ALTER TABLE shelter_assignments DROP CONSTRAINT IF EXISTS shelter_assignments_user_id_fkey;
ALTER TABLE shelter_assignments ADD CONSTRAINT shelter_assignments_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

-- Email logs table
ALTER TABLE email_logs DROP CONSTRAINT IF EXISTS email_logs_user_id_fkey;
ALTER TABLE email_logs ADD CONSTRAINT email_logs_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

-- Camp history table
ALTER TABLE camp_history DROP CONSTRAINT IF EXISTS camp_history_user_id_fkey;
ALTER TABLE camp_history ADD CONSTRAINT camp_history_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

-- Fee assignments table
ALTER TABLE fee_assignments DROP CONSTRAINT IF EXISTS fee_assignments_user_id_fkey;
ALTER TABLE fee_assignments ADD CONSTRAINT fee_assignments_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE fee_assignments DROP CONSTRAINT IF EXISTS fee_assignments_assigned_by_fkey;
ALTER TABLE fee_assignments ADD CONSTRAINT fee_assignments_assigned_by_fkey
  FOREIGN KEY (assigned_by) REFERENCES profiles(id) ON DELETE SET NULL;

-- Discounts applied table
ALTER TABLE discounts_applied DROP CONSTRAINT IF EXISTS discounts_applied_user_id_fkey;
ALTER TABLE discounts_applied ADD CONSTRAINT discounts_applied_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE discounts_applied DROP CONSTRAINT IF EXISTS discounts_applied_applied_by_fkey;
ALTER TABLE discounts_applied ADD CONSTRAINT discounts_applied_applied_by_fkey
  FOREIGN KEY (applied_by) REFERENCES profiles(id) ON DELETE SET NULL;

-- Email broadcasts table
ALTER TABLE email_broadcasts DROP CONSTRAINT IF EXISTS email_broadcasts_sent_by_fkey;
ALTER TABLE email_broadcasts ADD CONSTRAINT email_broadcasts_sent_by_fkey
  FOREIGN KEY (sent_by) REFERENCES profiles(id) ON DELETE SET NULL;
