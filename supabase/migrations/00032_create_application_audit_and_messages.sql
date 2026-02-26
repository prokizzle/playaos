-- Application audit logs: tracks all actions on applications
CREATE TABLE application_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN (
    'status_changed',
    'note_added',
    'message_sent',
    'message_received',
    'approved',
    'rejected',
    'interview_invite_sent'
  )),
  details JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_application_audit_logs_application ON application_audit_logs(application_id);
CREATE INDEX idx_application_audit_logs_actor ON application_audit_logs(actor_user_id);
CREATE INDEX idx_application_audit_logs_created ON application_audit_logs(created_at);

-- Application messages: stores all messages between admins and applicants
CREATE TABLE application_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  from_email TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  resend_id TEXT,
  sender_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_application_messages_application ON application_messages(application_id);
CREATE INDEX idx_application_messages_direction ON application_messages(direction);
CREATE INDEX idx_application_messages_created ON application_messages(created_at);
CREATE INDEX idx_application_messages_resend_id ON application_messages(resend_id);

-- Trigger function to auto-log status changes
CREATE OR REPLACE FUNCTION log_application_status_change()
RETURNS TRIGGER AS $$
BEGIN
  -- Only log if status actually changed
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO application_audit_logs (
      application_id,
      actor_user_id,
      action,
      details
    ) VALUES (
      NEW.id,
      -- Use decision_made_by_user_id if available (for approve/reject actions)
      COALESCE(NEW.decision_made_by_user_id, auth.uid()),
      'status_changed',
      jsonb_build_object(
        'old_status', OLD.status,
        'new_status', NEW.status
      )
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create trigger for status changes
CREATE TRIGGER application_status_change_trigger
  AFTER UPDATE ON applications
  FOR EACH ROW
  EXECUTE FUNCTION log_application_status_change();

-- Update webhook_logs to include resend provider
ALTER TABLE webhook_logs
  DROP CONSTRAINT IF EXISTS webhook_logs_provider_check;

ALTER TABLE webhook_logs
  ADD CONSTRAINT webhook_logs_provider_check
  CHECK (provider IN ('givebutter', 'calcom', 'resend'));

-- RLS policies for audit logs (admins only)
ALTER TABLE application_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view application audit logs"
  ON application_audit_logs FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "Admins can insert application audit logs"
  ON application_audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- RLS policies for messages (admins only)
ALTER TABLE application_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view application messages"
  ON application_messages FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "Admins can insert application messages"
  ON application_messages FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Service role needs access for webhook processing
CREATE POLICY "Service role full access to audit logs"
  ON application_audit_logs FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Service role full access to messages"
  ON application_messages FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
