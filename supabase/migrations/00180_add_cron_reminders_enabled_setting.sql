-- Add camp setting to toggle cron reminders (payment, shift, document, onboarding) on/off.
-- When value is 'false', the /api/cron/reminders job skips sending. Default is disabled (false); admins turn on when ready.

INSERT INTO camp_settings (key, value, description) VALUES
  ('cron_reminders_enabled', 'false', 'When true, the daily cron job sends payment/shift/document/onboarding reminders. Set to true to enable (default off).')
ON CONFLICT (key) DO NOTHING;
