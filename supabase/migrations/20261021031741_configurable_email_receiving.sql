-- Existing receipt ledger and tenant policies remain authoritative. No provider is activated.
set lock_timeout = '2s';
set statement_timeout = '20s';

alter table public.webhook_logs drop constraint webhook_logs_provider_check;
alter table public.webhook_logs add constraint webhook_logs_provider_check
  check (provider = any(array['givebutter','calcom','resend','ses','documenso','stripe'])) not valid;
