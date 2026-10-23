-- Migration: Add push notification preferences to profiles
-- Stores per-topic subscription state for mobile push notifications

ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS push_notification_prefs JSONB DEFAULT '{
  "shift_reminders": true,
  "event_updates": true,
  "camp_announcements": true,
  "payment_reminders": true,
  "document_requests": true
}'::jsonb;

COMMENT ON COLUMN profiles.push_notification_prefs IS 'Push notification topic subscriptions: {shift_reminders, event_updates, camp_announcements, payment_reminders, document_requests}';

-- Set all existing profiles to receive all push notifications (preserve current behavior)
UPDATE profiles
SET push_notification_prefs = '{
  "shift_reminders": true,
  "event_updates": true,
  "camp_announcements": true,
  "payment_reminders": true,
  "document_requests": true
}'::jsonb
WHERE push_notification_prefs IS NULL OR push_notification_prefs = '{}'::jsonb;
