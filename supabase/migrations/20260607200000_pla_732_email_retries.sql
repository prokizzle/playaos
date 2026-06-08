-- PLA-732 (PLA-722 Slice 1): Email retry registry table.
-- Tracks every failed email delivery attempt for retry orchestration.
-- The id column (random UUID) can serve as an idempotency key when
-- callers supply a deterministic UUID derived from email_id + attempt.

DO $$ BEGIN
  CREATE TYPE email_retry_status AS ENUM (
    'pending',
    'in_progress',
    'delivered',
    'soft_bounced',
    'hard_bounced',
    'complained',
    'suppressed',
    'dead'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE email_failure_class AS ENUM (
    'transient',
    'permanent_invalid',
    'permanent_complaint',
    'permanent_suppressed'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS email_retries (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email_log_id      UUID REFERENCES email_logs(id) ON DELETE SET NULL,
  recipient_address TEXT NOT NULL,
  status            email_retry_status NOT NULL DEFAULT 'pending',
  retry_count       INTEGER NOT NULL DEFAULT 0,
  next_retry_at     TIMESTAMPTZ,
  last_smtp_code    INTEGER,
  last_smtp_message TEXT,
  failure_class     email_failure_class,
  org_id            UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_retries_next_retry
  ON email_retries USING btree (next_retry_at)
  WHERE status = 'pending' AND next_retry_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_email_retries_org
  ON email_retries USING btree (org_id);

ALTER TABLE email_retries ENABLE ROW LEVEL SECURITY;

CREATE POLICY email_retries_read_org ON email_retries
  FOR SELECT
  TO authenticated
  USING (org_id = public.current_org_id());

-- Auto-maintain updated_at via moddatetime extension (PLA-337)
DROP TRIGGER IF EXISTS handle_email_retries_updated_at ON email_retries;
CREATE TRIGGER handle_email_retries_updated_at
  BEFORE UPDATE ON email_retries
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);
