-- PLA-1277: sweep orphaned profile-photo objects on the ADR-089 Node path.
--
-- Uploads land at unique {profileId}/{uuid}.{ext} keys and only the replaced key
-- is cleaned inline, so abandoned uploads leave unreferenced objects. Deleting
-- them needs the Storage API (removing a storage.objects row would orphan the
-- blob), so this invokes the `profile-photo-sweep` Node job.
--
-- cron_profile_photo_sweep() ships unarmed; arm after reviewing a first manual
-- run's stats.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.cron_profile_photo_sweep()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public._invoke_scheduled_job('profile-photo-sweep');
END;
$$;

COMMENT ON FUNCTION public.cron_profile_photo_sweep() IS
  'ADR-089 invoker for profile-photo-sweep. Not scheduled until arming; PLA-1277 ships the function only.';

REVOKE ALL ON FUNCTION public.cron_profile_photo_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_profile_photo_sweep() TO service_role;
