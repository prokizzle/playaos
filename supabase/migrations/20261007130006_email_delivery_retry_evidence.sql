-- Preserve source delivery evidence for migrated Waffles sends. email_retries
-- (PLA-801) remains the only retry queue: these columns are evidence, and migrated
-- failed/queued rows are imported in a terminal status so nothing re-sends from here.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- One ALTER: a single ACCESS EXCLUSIVE acquisition instead of six. Every column is
-- nullable or has a constant default, so this is a catalog-only change (no rewrite).
ALTER TABLE public.email_logs
  ADD COLUMN IF NOT EXISTS template_id text,
  ADD COLUMN IF NOT EXISTS template_variables jsonb,
  ADD COLUMN IF NOT EXISTS recipient_email text,
  ADD COLUMN IF NOT EXISTS error text,
  ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- now() is evaluated once for the ADD COLUMN, so every native row that predates this
-- migration carries the apply time, not its real insert time. Backfilling from sent_at
-- would rewrite a possibly large table under this migration's timeouts, so the column is
-- documented instead: order or retain native history by sent_at.
COMMENT ON COLUMN public.email_logs.created_at IS
  'Row insert time. Native rows that existed before migration 20261007130006 carry that migration''s apply time, not their real insert time; use sent_at for their send history. Imported Waffles rows carry the source created_at.';
