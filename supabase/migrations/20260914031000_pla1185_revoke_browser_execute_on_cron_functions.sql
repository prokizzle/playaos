-- PLA-1185 review: browser roles could call six cron SECURITY DEFINER functions over RPC.
--
-- Supabase's default privileges grant EXECUTE on every new function in public to anon
-- and authenticated. These six were only revoked FROM PUBLIC, which leaves those two
-- grants in place, so anyone holding the anon key can call them through PostgREST
-- (/rest/v1/rpc/<name>):
--
--   _invoke_queue_worker(text), _invoke_ses_events()
--     POST to Edge Functions signed with Vault keys: paid invocations on demand and a
--     way to flood the workers. The keys themselves are not returned.
--   cron_stale_bookings(), cron_draft_cleanup()
--     run their cleanup writes on demand.
--   cron_bm_sync_alerts(), cron_bm_embedding_alerts()
--     run their alert queries on demand.
--
-- Nothing legitimate calls them as a browser role. pg_cron runs each as its owner, no
-- trigger or other function calls them, and no app or Edge code calls them over RPC
-- (checked against the local stack and the repo on 2026-09-14). service_role keeps
-- EXECUTE. The PLA-1185 functions in 20260914030000 revoke from anon and authenticated
-- themselves, and pla1185-scheduled-job-path.integration.test.ts fails if any public
-- _invoke_* or cron_* SECURITY DEFINER function is executable by either role.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

REVOKE ALL ON FUNCTION public._invoke_queue_worker(text) FROM anon, authenticated;
REVOKE ALL ON FUNCTION public._invoke_ses_events() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.cron_stale_bookings() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.cron_draft_cleanup() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.cron_bm_sync_alerts() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.cron_bm_embedding_alerts() FROM anon, authenticated;
