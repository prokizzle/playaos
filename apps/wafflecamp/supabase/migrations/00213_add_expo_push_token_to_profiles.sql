-- Add expo_push_token column to profiles for Expo mobile app push notifications.
-- Expo uses its own token format (ExponentPushToken[...]) separate from native APNs tokens
-- stored in device_tokens. The mobile app syncs this on login/startup.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS expo_push_token TEXT;

-- Index for looking up users by token (e.g., when processing delivery receipts)
CREATE INDEX IF NOT EXISTS idx_profiles_expo_push_token
  ON profiles (expo_push_token)
  WHERE expo_push_token IS NOT NULL;

COMMENT ON COLUMN profiles.expo_push_token IS 'Expo Push Token from the mobile app (ExponentPushToken[...])';
