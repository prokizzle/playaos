-- Add is_test_account flag for Apple reviewer accounts
-- These accounts are hidden from the public member directory
-- but remain visible in admin member lists

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS is_test_account boolean NOT NULL DEFAULT false;
