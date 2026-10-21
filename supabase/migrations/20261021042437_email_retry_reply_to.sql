-- Preserve application reply routing through the existing retry registry.
set lock_timeout = '2s';
set statement_timeout = '20s';

alter table public.email_retries add column reply_to text;
