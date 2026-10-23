-- Add delivery tracking columns to email_logs for the email delivery dashboard.
-- Enables logging at queue time (before QStash), status updates on delivery/failure,
-- and retry capability via stored template_id + template_variables.

ALTER TABLE email_logs ADD COLUMN template_id text;
ALTER TABLE email_logs ADD COLUMN template_variables jsonb;
ALTER TABLE email_logs ADD COLUMN status text;
ALTER TABLE email_logs ADD COLUMN error text;
ALTER TABLE email_logs ADD COLUMN retry_count integer DEFAULT 0 NOT NULL;
ALTER TABLE email_logs ADD COLUMN recipient_email text;

-- Backfill status for existing rows
UPDATE email_logs SET status = 'sent' WHERE status IS NULL AND sent_at IS NOT NULL;
UPDATE email_logs SET status = 'queued' WHERE status IS NULL AND sent_at IS NULL;

-- Now enforce NOT NULL + default for new rows
ALTER TABLE email_logs ALTER COLUMN status SET DEFAULT 'queued';
ALTER TABLE email_logs ALTER COLUMN status SET NOT NULL;

-- Index for dashboard queries
CREATE INDEX idx_email_logs_status ON email_logs (status);
