-- Add created_at column to email_logs for queued-tab ordering.
-- sent_at has DEFAULT NOW() and is used by cron email-retry to detect stuck
-- emails; created_at provides a separate timestamp for queue-time ordering.

-- Add column without default first so existing rows are null and backfill-able
ALTER TABLE email_logs ADD COLUMN created_at timestamptz;

-- Backfill for existing rows (use sent_at when available, NOW() for queued rows where sent_at is null)
UPDATE email_logs
SET created_at = COALESCE(sent_at, NOW())
WHERE created_at IS NULL;

-- Set default for future rows and make it non-null going forward
ALTER TABLE email_logs ALTER COLUMN created_at SET DEFAULT NOW();
ALTER TABLE email_logs ALTER COLUMN created_at SET NOT NULL;

-- Composite index for status-filtered delivery tabs and stale queued/failed retry scans
CREATE INDEX idx_email_logs_status_created_at ON email_logs (status, created_at);
