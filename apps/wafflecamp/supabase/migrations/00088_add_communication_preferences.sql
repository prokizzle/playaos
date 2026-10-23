-- Migration: Add communication preferences to profiles
-- Supports email marketing opt-in, future SMS/WhatsApp, and admin notification preferences

-- Member communication preferences
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS email_marketing_opt_in BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS sms_opt_in BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS whatsapp_opt_in BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS marketing_opt_in_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS marketing_opt_out_at TIMESTAMPTZ;

-- Admin notification preferences (JSONB for flexibility)
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS admin_notification_prefs JSONB DEFAULT '{}'::jsonb;

-- Comments for documentation
COMMENT ON COLUMN profiles.email_marketing_opt_in IS 'User opted in to marketing emails';
COMMENT ON COLUMN profiles.sms_opt_in IS 'User opted in to SMS messages (future)';
COMMENT ON COLUMN profiles.whatsapp_opt_in IS 'User opted in to WhatsApp messages (future)';
COMMENT ON COLUMN profiles.marketing_opt_in_at IS 'Timestamp when user opted in (for legal compliance)';
COMMENT ON COLUMN profiles.marketing_opt_out_at IS 'Timestamp when user opted out (for legal compliance)';
COMMENT ON COLUMN profiles.admin_notification_prefs IS 'Admin notification preferences: {applications: bool, payments: bool, shifts: bool}';

-- Set existing admins to receive all notifications (preserve current behavior)
UPDATE profiles
SET admin_notification_prefs = '{"applications": true, "payments": true, "shifts": true}'::jsonb
WHERE role IN ('admin', 'super_admin')
  AND admin_notification_prefs = '{}'::jsonb;
