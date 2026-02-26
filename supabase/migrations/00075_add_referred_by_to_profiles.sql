-- Migration: Add referred_by_user_id to profiles table
-- Allows members to set/update who referred them from the member portal

ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS referred_by_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL;

-- Index for looking up referrals
CREATE INDEX IF NOT EXISTS idx_profiles_referred_by ON profiles(referred_by_user_id);

-- Migrate existing referrer data from applications table (one-time backfill)
UPDATE profiles p
SET referred_by_user_id = a.referred_by_user_id
FROM applications a
WHERE p.id = a.user_id
  AND a.referred_by_user_id IS NOT NULL
  AND p.referred_by_user_id IS NULL;

COMMENT ON COLUMN profiles.referred_by_user_id IS 'The member who referred this person to the camp';
