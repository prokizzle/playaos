-- Migration: Allow open/click status tracking in campaign_email_logs
-- Extends the status CHECK constraint to include 'opened' and 'clicked' values
-- so the SES webhook can record open and click events from the configuration set.

ALTER TABLE public.campaign_email_logs
  DROP CONSTRAINT IF EXISTS campaign_email_logs_status_check;

ALTER TABLE public.campaign_email_logs
  ADD CONSTRAINT campaign_email_logs_status_check
  CHECK (status IN ('sent', 'bounced', 'complained', 'opened', 'clicked'));

-- Index on ses_message_id for fast webhook lookups (open/click/bounce events
-- arrive with the SES message ID, not campaign_id + user_id).
CREATE INDEX IF NOT EXISTS idx_campaign_email_logs_ses_message_id
  ON public.campaign_email_logs(ses_message_id);
