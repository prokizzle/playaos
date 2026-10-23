-- Include pg_temp in the search_path of the bm_sync_locks SECURITY DEFINER
-- functions to prevent search_path injection attacks.
-- Matches the repo's security hardening convention from 00239_security_hardening.sql.

ALTER FUNCTION public.try_acquire_sync_lock(text, uuid, integer)
  SET search_path = public, pg_temp;

ALTER FUNCTION public.release_sync_lock(text, uuid)
  SET search_path = public, pg_temp;
