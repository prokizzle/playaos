-- Run separately so validation does not retain the preceding DDL's exclusive lock.
set lock_timeout = '2s';
set statement_timeout = '20s';

alter table public.webhook_logs validate constraint webhook_logs_provider_check;
