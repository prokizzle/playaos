-- Distributed lock for the sync-burn-data edge function.
-- Replaces the timestamp-based stale check in bm_sync_meta with a proper
-- row lock + lease that survives long-running syncs and is automatically
-- recoverable if the holder crashes (lease expires).

CREATE TABLE IF NOT EXISTS bm_sync_locks (
  key text PRIMARY KEY,
  owner uuid NOT NULL,
  acquired_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz NOT NULL
);

-- Atomic acquire: insert if no row, OR take over if existing lease expired.
-- Returns the row only when this caller now owns the lock.
CREATE OR REPLACE FUNCTION public.try_acquire_sync_lock(
  p_key text,
  p_owner uuid,
  p_lease_seconds integer
) RETURNS TABLE (key text, owner uuid, lease_until timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO bm_sync_locks (key, owner, lease_until)
  VALUES (p_key, p_owner, now() + (p_lease_seconds || ' seconds')::interval)
  ON CONFLICT (key) DO UPDATE
    SET owner = EXCLUDED.owner,
        acquired_at = now(),
        lease_until = EXCLUDED.lease_until
    WHERE bm_sync_locks.lease_until < now()
  RETURNING bm_sync_locks.key, bm_sync_locks.owner, bm_sync_locks.lease_until;
$$;

-- Release: only the holder can release.
CREATE OR REPLACE FUNCTION public.release_sync_lock(p_key text, p_owner uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH deleted AS (
    DELETE FROM bm_sync_locks
    WHERE key = p_key AND owner = p_owner
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM deleted);
$$;

REVOKE ALL ON FUNCTION public.try_acquire_sync_lock(text, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_sync_lock(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.try_acquire_sync_lock(text, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_sync_lock(text, uuid) TO service_role;
