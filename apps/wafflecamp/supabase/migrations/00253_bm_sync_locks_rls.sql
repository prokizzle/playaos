-- Lock down bm_sync_locks. Only the SECURITY DEFINER RPCs
-- (try_acquire_sync_lock / release_sync_lock) should manipulate it.

ALTER TABLE public.bm_sync_locks ENABLE ROW LEVEL SECURITY;

-- No policies = no access for non-superuser roles (anon/authenticated).
-- Defense in depth: also revoke explicit table privileges in case a future
-- grant accidentally re-enables access without policies.
REVOKE ALL ON public.bm_sync_locks FROM anon, authenticated;
