-- PLA-801: persist re-sendable content on email_retries so the retry cron can actually
-- re-send a failed email. Previously the executor only advanced a counter — nothing was
-- stored to re-transmit, and nothing enqueued rows. These columns are nullable; pre-existing
-- rows (none in practice) carry no content and are skipped by the re-send path.
set lock_timeout = '2s';
set statement_timeout = '30s';

alter table email_retries
  add column if not exists subject text,
  add column if not exists html text,
  add column if not exists email_type text;
