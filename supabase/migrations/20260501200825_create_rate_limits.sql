-- Per-tier API rate limiting (PLA-389).
--
-- Stores per-org request counts in fixed 1-minute windows. The services/api
-- Hono middleware enforces 60/min (free), 600/min (camp), unlimited (network)
-- on pk_live_* API keys via INSERT ... ON CONFLICT DO UPDATE atomic
-- increments. The composite PK (org_id, window_start) is the gate for both
-- the conflict target and the per-window counter; the secondary index on
-- window_start alone is for the cleanup cron's range scan.

CREATE TABLE "public"."rate_limits" (
  "org_id" uuid NOT NULL REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
  "window_start" timestamptz NOT NULL,
  "request_count" integer NOT NULL DEFAULT 1,
  PRIMARY KEY ("org_id", "window_start")
);

CREATE INDEX "idx_rate_limits_window_start"
  ON "public"."rate_limits" USING btree ("window_start");

ALTER TABLE "public"."rate_limits" OWNER TO "postgres";

-- rate_limits is a billing-enforcement table; only the API service (running
-- as service_role via DATABASE_URL) writes to it. Defense-in-depth here is
-- two-layered: (1) explicit REVOKE/GRANT to keep anon and authenticated off
-- the grants list (Supabase's default privileges grant ALL to those roles
-- on every public-schema table — undo it explicitly), and (2) RLS with no
-- policies so even if a future migration re-grants by mistake, non-bypassrls
-- roles still hit a deny-all gate.
REVOKE ALL ON TABLE "public"."rate_limits" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."rate_limits" TO "postgres";
GRANT ALL ON TABLE "public"."rate_limits" TO "service_role";

ALTER TABLE "public"."rate_limits" ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- Cleanup cron: delete rows older than 2 minutes every minute.
-- Pattern mirrors 20260327000000_migrate_cron_to_pg_cron.sql; the 2-minute
-- retention is a safety margin around the 1-minute window so an in-flight
-- request can never miss its own window's counter.
-- ============================================================================
CREATE OR REPLACE FUNCTION cron_rate_limits_cleanup()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM rate_limits WHERE window_start < now() - interval '2 minutes';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RAISE LOG 'cron:rate-limits-cleanup: deleted % rows', deleted_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:rate-limits-cleanup FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- The function is SECURITY DEFINER, so a stray EXECUTE grant to PUBLIC would
-- let any role bulk-DELETE rate-limit rows under postgres' privileges. Lock
-- it down explicitly; only postgres + service_role need to call it (postgres
-- runs the cron job, service_role for any administrative invocation).
REVOKE ALL ON FUNCTION cron_rate_limits_cleanup() FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION cron_rate_limits_cleanup() TO "postgres", "service_role";

-- Idempotent re-registration: drop the prior schedule (if any) before adding
-- the new one. Mirrors the pattern in 20260327000000_migrate_cron_to_pg_cron.sql.
SELECT cron.unschedule('cron-rate-limits-cleanup')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-rate-limits-cleanup');

SELECT cron.schedule('cron-rate-limits-cleanup', '* * * * *', $$SELECT cron_rate_limits_cleanup()$$);
