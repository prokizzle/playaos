-- PLA-1185: claim token for email_retries in_progress rows.
-- updated_at cannot version a claim: handle_updated_at / moddatetime(updated_at)
-- overwrites it on every UPDATE, so finish() matching on updated_at never lands.

set lock_timeout = '2s';
set statement_timeout = '30s';

alter table public.email_retries
  add column if not exists claim_token uuid;

comment on column public.email_retries.claim_token is
  'Set when status becomes in_progress; cleared on finish/release. Finish matches this token so moddatetime-updated updated_at cannot be the claim version.';
