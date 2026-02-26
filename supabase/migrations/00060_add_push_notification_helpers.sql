-- Migration: Push Notification Helpers
-- Database functions to trigger push notifications for common events

-- Function to send push notification via Edge Function
-- Called from database triggers or manually
CREATE OR REPLACE FUNCTION send_push_notification(
  p_user_ids UUID[],
  p_category TEXT,
  p_title TEXT,
  p_body TEXT,
  p_data JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB AS $$
DECLARE
  v_result JSONB;
BEGIN
  -- Call the Edge Function using pg_net (if available) or http extension
  -- This is a placeholder - actual implementation depends on your setup
  -- Option 1: Use pg_net extension
  -- Option 2: Use http extension
  -- Option 3: Use database webhooks

  -- For now, log the notification request
  INSERT INTO notification_log (user_ids, category, title, body, data, created_at)
  VALUES (p_user_ids, p_category, p_title, p_body, p_data, now())
  RETURNING jsonb_build_object('logged', true, 'id', id) INTO v_result;

  RETURN v_result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create notification log table for debugging and retry logic
CREATE TABLE IF NOT EXISTS notification_log (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_ids UUID[] NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  data JSONB DEFAULT '{}'::JSONB,
  status TEXT DEFAULT 'pending', -- pending, sent, failed
  sent_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index for processing pending notifications
CREATE INDEX IF NOT EXISTS idx_notification_log_status
  ON notification_log(status, created_at)
  WHERE status = 'pending';

-- Enable RLS
ALTER TABLE notification_log ENABLE ROW LEVEL SECURITY;

-- Only service role can access notification log
CREATE POLICY "Service role can manage notification log"
  ON notification_log
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Admins can view notification log
CREATE POLICY "Admins can view notification log"
  ON notification_log
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE id = auth.uid()
      AND role IN ('admin', 'super_admin')
    )
  );

-- Example trigger: Notify user when their application status changes
CREATE OR REPLACE FUNCTION notify_application_status_change()
RETURNS TRIGGER AS $$
DECLARE
  v_title TEXT;
  v_body TEXT;
BEGIN
  -- Only notify on status changes
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    CASE NEW.status
      WHEN 'approved' THEN
        v_title := 'Application Approved!';
        v_body := 'Congratulations! Your Waffle Camp application has been approved.';
      WHEN 'rejected' THEN
        v_title := 'Application Update';
        v_body := 'Your Waffle Camp application status has been updated.';
      WHEN 'interview_scheduled' THEN
        v_title := 'Interview Scheduled';
        v_body := 'Your Waffle Camp interview has been scheduled.';
      WHEN 'waitlisted' THEN
        v_title := 'Application Update';
        v_body := 'You have been added to the Waffle Camp waitlist.';
      ELSE
        RETURN NEW;
    END CASE;

    -- Log the notification (Edge Function will pick it up)
    INSERT INTO notification_log (user_ids, category, title, body, data)
    VALUES (
      ARRAY[NEW.user_id],
      'APPLICATION_UPDATE',
      v_title,
      v_body,
      jsonb_build_object('application_id', NEW.id, 'status', NEW.status)
    );
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Apply trigger to applications table if it exists
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'applications') THEN
    DROP TRIGGER IF EXISTS application_status_notification ON applications;
    CREATE TRIGGER application_status_notification
      AFTER UPDATE ON applications
      FOR EACH ROW
      EXECUTE FUNCTION notify_application_status_change();
  END IF;
END $$;

-- Example trigger: Notify admins of new applications
CREATE OR REPLACE FUNCTION notify_new_application()
RETURNS TRIGGER AS $$
DECLARE
  v_admin_ids UUID[];
BEGIN
  -- Get all admin user IDs
  SELECT ARRAY_AGG(id) INTO v_admin_ids
  FROM profiles
  WHERE role IN ('admin', 'super_admin');

  IF v_admin_ids IS NOT NULL AND array_length(v_admin_ids, 1) > 0 THEN
    INSERT INTO notification_log (user_ids, category, title, body, data)
    VALUES (
      v_admin_ids,
      'ADMIN_ALERT',
      'New Application',
      'A new membership application has been submitted.',
      jsonb_build_object('application_id', NEW.id)
    );
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Apply trigger to applications table if it exists
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'applications') THEN
    DROP TRIGGER IF EXISTS new_application_notification ON applications;
    CREATE TRIGGER new_application_notification
      AFTER INSERT ON applications
      FOR EACH ROW
      EXECUTE FUNCTION notify_new_application();
  END IF;
END $$;

-- Add comments
COMMENT ON TABLE notification_log IS 'Log of push notifications to be sent or that have been sent';
COMMENT ON FUNCTION send_push_notification IS 'Queue a push notification to be sent to specified users';
