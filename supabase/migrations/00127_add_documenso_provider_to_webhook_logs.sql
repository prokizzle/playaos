-- Add 'documenso' to webhook_logs provider constraint
-- The documenso webhook handler already writes this provider value
ALTER TABLE webhook_logs
  DROP CONSTRAINT IF EXISTS webhook_logs_provider_check;

ALTER TABLE webhook_logs
  ADD CONSTRAINT webhook_logs_provider_check
  CHECK (provider IN ('givebutter', 'calcom', 'resend', 'documenso'));
