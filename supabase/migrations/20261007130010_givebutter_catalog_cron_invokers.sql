-- Waffles cutover: ADR-089 invokers for the Givebutter catalog jobs registered in
-- services/api/src/jobs/registry.ts.
--
--   givebutter-catalog-sync      refreshes each camp's cached campaign/item catalog
--   givebutter-tier-drift-check  warns when a camp's Base Dues tier points at an inactive or
--                                missing campaign/item, or the catalog is over 48h stale
--
-- Both ship unarmed. Arm them at cutover with the Waffles vercel.json schedules:
--   SELECT cron.schedule('givebutter-catalog-sync', '0 3 * * *', 'SELECT public.cron_givebutter_catalog_sync()');
--   SELECT cron.schedule('givebutter-tier-drift-check', '0 13 * * *', 'SELECT public.cron_givebutter_tier_drift_check()');
-- Until then, run them by hand through POST /api/internal/jobs/<name>.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.cron_givebutter_catalog_sync()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public._invoke_scheduled_job('givebutter-catalog-sync');
END;
$$;

COMMENT ON FUNCTION public.cron_givebutter_catalog_sync() IS
  'ADR-089 invoker for givebutter-catalog-sync. Not scheduled until arming (0 3 * * *).';

REVOKE ALL ON FUNCTION public.cron_givebutter_catalog_sync() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_givebutter_catalog_sync() TO service_role;

CREATE OR REPLACE FUNCTION public.cron_givebutter_tier_drift_check()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public._invoke_scheduled_job('givebutter-tier-drift-check');
END;
$$;

COMMENT ON FUNCTION public.cron_givebutter_tier_drift_check() IS
  'ADR-089 invoker for givebutter-tier-drift-check. Not scheduled until arming (0 13 * * *).';

REVOKE ALL ON FUNCTION public.cron_givebutter_tier_drift_check() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_givebutter_tier_drift_check() TO service_role;
