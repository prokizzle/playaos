-- PLA-1158 / playa-0i3qp.11.105: keep net._http_response from bloating again.
--
-- Live on merge: it changes only storage parameters on one pg_net table. No data or schema changes.
--
-- pg_net writes one row per HTTP request that pg_cron fires and deletes rows older than
-- pg_net.ttl in small batches. On 2026-11-18 the heap was 123 MB for 99 live rows, with
-- last_autovacuum null. Every TTL delete scans that heap, which is the load behind the 11-12
-- stall and the 11-17/11-18 ECHECKOUTTIMEOUT and EAUTHQUERY bursts. Default autovacuum waits
-- for 20% of the table to be dead, and that threshold is not reached reliably for a
-- small, high-churn table. The heap grows to its peak and stays there.
--
-- This migration does not shrink the heap. A TRUNCATE (owner-approved, run by hand) does that.
-- These settings let autovacuum reclaim dead rows after every few thousand deletes, so freed
-- space is reused and the heap stays near its live size.
--
-- pg_net owns this table, and in hosted Supabase the owner may be supabase_admin, not the
-- migration role. ALTER TABLE ... SET needs ownership. If the migration role is not the owner,
-- or pg_net is not installed (some local stacks), this raises a WARNING and changes nothing.
-- The deploy does not fail. Check the result with:
--   SELECT reloptions FROM pg_class WHERE oid = 'net._http_response'::regclass;
DO $$
BEGIN
  ALTER TABLE net._http_response SET (
    autovacuum_vacuum_scale_factor = 0,
    autovacuum_vacuum_threshold = 5000,
    autovacuum_vacuum_insert_scale_factor = 0,
    autovacuum_vacuum_insert_threshold = 5000
  );
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE WARNING 'PLA-1158: net._http_response autovacuum not tuned: migration role does not own it (%)', SQLERRM;
  WHEN undefined_table OR invalid_schema_name THEN
    RAISE WARNING 'PLA-1158: net._http_response autovacuum not tuned: table not present (%)', SQLERRM;
END
$$;
