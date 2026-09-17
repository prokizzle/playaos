-- PLA-1220: retire PLA-328 member-status pg_net trigger (ADR-089 §6).
--
-- Production check 2026-09-17 (playa-os / exampleprojectrefaaa):
--   current_setting('app.webhook_endpoint', true) → NULL
--   current_setting('app.webhook_secret', true) → NULL
--   trg_member_status_change and handle_member_status_change() both present
-- So every status change has been skipping with a WARNING since PLA-328 shipped.
-- The /api/webhooks/db/member-status receiver only acknowledged; email stays in
-- the portal approval path. Retire rather than re-arm onto Vault.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

DROP TRIGGER IF EXISTS trg_member_status_change ON public.profiles;
DROP FUNCTION IF EXISTS public.handle_member_status_change();
