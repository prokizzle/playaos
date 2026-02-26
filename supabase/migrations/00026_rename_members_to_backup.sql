-- Rename members table to members_backup for 30-day rollback capability
-- Do NOT drop the table - keep it for recovery if needed

-- First, drop views that depend on members table
DROP VIEW IF EXISTS member_shift_eligibility;

-- Remove triggers that are no longer needed
DROP TRIGGER IF EXISTS members_set_referral_code ON members;
DROP TRIGGER IF EXISTS members_updated_at ON members;

-- Remove indexes that reference member_id (already cleaned up in FK migration, but being thorough)
DROP INDEX IF EXISTS idx_members_email;
DROP INDEX IF EXISTS idx_members_auth_user;
DROP INDEX IF EXISTS idx_members_referral_code;
DROP INDEX IF EXISTS idx_members_status;
DROP INDEX IF EXISTS idx_members_role;

-- Rename the table
ALTER TABLE members RENAME TO members_backup;

-- Add a comment explaining what this is
COMMENT ON TABLE members_backup IS 'Backup of members table from user-centric migration on 2025-01-24. Safe to drop after 30 days if no issues. Contains auth_user_id linking to profiles.id for reference.';
