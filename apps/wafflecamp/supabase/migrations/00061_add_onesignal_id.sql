-- Migration: Add OneSignal subscription ID to profiles
-- Stores the OneSignal subscription ID for push notifications

ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS onesignal_subscription_id TEXT;

-- Index for looking up by subscription ID
CREATE INDEX IF NOT EXISTS idx_profiles_onesignal_id
  ON profiles(onesignal_subscription_id)
  WHERE onesignal_subscription_id IS NOT NULL;

-- Comment
COMMENT ON COLUMN profiles.onesignal_subscription_id IS 'OneSignal subscription ID for push notifications';
