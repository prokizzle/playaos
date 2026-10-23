-- Harden refund_events table:
-- 1. Unique constraint to prevent duplicate webhook deliveries
-- 2. Enable RLS so only finance admins can read/update via authenticated role
-- 3. Revoke the overly-broad authenticated grants from 00242

ALTER TABLE refund_events
  ADD CONSTRAINT refund_events_givebutter_refund_id_key UNIQUE (givebutter_refund_id);

ALTER TABLE refund_events ENABLE ROW LEVEL SECURITY;

REVOKE SELECT, INSERT, UPDATE ON refund_events FROM authenticated;

CREATE POLICY "Finance admins can view refund events"
  ON refund_events FOR SELECT
  TO authenticated
  USING (current_user_has_role('finance'));

CREATE POLICY "Finance admins can link refund events"
  ON refund_events FOR UPDATE
  TO authenticated
  USING (current_user_has_role('finance'))
  WITH CHECK (current_user_has_role('finance'));

-- service_role bypasses RLS and retains full access for webhook inserts / server actions
GRANT SELECT, INSERT, UPDATE ON refund_events TO service_role;
