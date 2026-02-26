-- Migration: Add developer flag for portal access override
-- Allows developers to maintain member status while having full admin portal access

ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS is_developer BOOLEAN DEFAULT FALSE;

COMMENT ON COLUMN profiles.is_developer IS 'Grants super_admin portal access without changing role. For developers who are also camp members.';

-- Create index for quick lookups
CREATE INDEX IF NOT EXISTS idx_profiles_is_developer ON profiles(is_developer) WHERE is_developer = TRUE;
