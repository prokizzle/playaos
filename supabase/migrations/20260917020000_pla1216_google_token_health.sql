-- PLA-1216: Google admin token health on the ADR-089 Node path.
--
-- Replaces Edge supabase/functions/cron-token-expiry (deleted in the same PR).
-- cron_google_token_health() ships unarmed — arm when the calendar integration
-- has its first admin, or when Phase 3 imports Waffles admin_google_tokens rows.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.cron_google_token_health()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public._invoke_scheduled_job('google-token-health');
END;
$$;

COMMENT ON FUNCTION public.cron_google_token_health() IS
  'ADR-089 invoker for google-token-health. Not scheduled until arming; PLA-1216 ships the function only.';

REVOKE ALL ON FUNCTION public.cron_google_token_health() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_google_token_health() TO service_role;
