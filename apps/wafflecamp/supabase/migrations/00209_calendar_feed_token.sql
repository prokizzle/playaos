-- Add calendar feed token to profiles for webcal feed authentication.
-- Calendar apps can't use session cookies, so feeds use a token-based URL.
-- Token is looked up via service_role (bypasses RLS), so it's not exposed
-- to other authenticated users through the profiles RLS policies.

ALTER TABLE profiles ADD COLUMN calendar_feed_token uuid;
CREATE UNIQUE INDEX idx_profiles_calendar_feed_token
  ON profiles (calendar_feed_token)
  WHERE calendar_feed_token IS NOT NULL;
