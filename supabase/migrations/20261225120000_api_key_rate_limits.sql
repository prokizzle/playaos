-- Per-API-key abuse limit (ADR-136). Additive: creates public.api_key_rate_limits, adds
-- api_keys.rate_limit_per_minute, and caps each org at 10 active API keys. Nothing is dropped.
--
-- Why per key, not per org: the per-org bucket (public.rate_limits, 20260501200825) let one
-- integration lock out the whole camp. A leaked key, a runaway script, or a member surge on the
-- camp website all drew on one shared 600/min budget, so any of them could 429 every other caller
-- in the org. Keyed by api_keys.id, a flood on one key leaves the org's other keys untouched.
--
-- api_keys.rate_limit_per_minute: NULL means the default (600 requests/minute, a constant in the
-- services/api rate limiter, which ships in a follow-up PR). A value from 1 to 10000 overrides it
-- for that key. First-party camp-site keys (apps/wafflecamp,
-- apps/brc-pickleball-club) get a higher value by hand; ADR-136 has the sizing and the UPDATE. The
-- CHECK refuses 0, negatives and anything above 10000: "no limit" is not a per-key option.
--
-- Only postgres and service_role may set or change rate_limit_per_minute. The authenticated role
-- (and rls_client, which inherits it) keeps table-level INSERT and UPDATE on api_keys, gated only by
-- the super_admin RLS policies, and a new column inherits table-level privileges. A REVOKE cannot
-- take one column out of a table-level grant, and a table-level REVOKE would also strip the column
-- ACLs, so a trigger enforces it: without it, a stolen super_admin session could PATCH its own key
-- to 10000/min through PostgREST.
--
-- The counter (written by the follow-up PR's services/api code): one statement per authenticated
-- request, as dbAdmin (postgres), incrementing one to three buckets of the key at once ('key'; or
-- 'member:<sub>' plus 'members' for a request with a verified member token):
--   INSERT INTO public.api_key_rate_limits (key_id, bucket, window_start, request_count)
--   SELECT $key, v.bucket, date_trunc('minute', now()), 1 FROM (VALUES ($bucket), ...) v(bucket)
--   ON CONFLICT (key_id, bucket, window_start)
--   DO UPDATE SET request_count = api_key_rate_limits.request_count + 1
--   RETURNING bucket, request_count, window_start;
--
-- Deploy order: this migration ships on its own, BEFORE the services/api code that reads
-- rate_limit_per_minute and writes api_key_rate_limits (expand, then code). Code already deployed
-- does not read either, so it keeps working against the migrated database.
--
-- Access: same deny-all posture as rate_limits. RLS on with no policy; ALL revoked from PUBLIC,
-- anon, authenticated and rls_client; postgres and service_role keep ALL. dbAdmin connects as
-- postgres, the table owner.
--
-- public.rate_limits (the per-org counter) is untouched and stays in use until the follow-up code
-- moves to api_key_rate_limits. A later PR drops it with its cron job.
--
-- Active-key cap: an org may have at most 10 active API keys. Per-key limits alone let a super_admin, or a stolen super_admin
-- session, mint N keys for N times the limit. "Active" is what validateApiKey accepts: revoked_at IS
-- NULL and (expires_at IS NULL OR expires_at > now()). Enforced by trigger
-- api_keys_enforce_active_key_limit, so every write path (dbAdmin, dbRls, PostgREST) is covered. It
-- fires on INSERT, and on an UPDATE that makes a key active again or moves it to another org
-- (clearing revoked_at, pushing expires_at into the future, changing org_id). A per-org advisory
-- lock serializes the count-then-write, so two parallel inserts at 9 cannot both pass. The error is
-- SQLSTATE 23514 (check_violation) with constraint name api_keys_active_key_limit. Until the
-- follow-up PR maps it to a typed error in createApiKey, the portal shows a generic error for an
-- 11th key. Existing rows are not checked: an org already above 10 keeps its keys and only cannot
-- add more until it is back under the cap.
--
-- Limits of the cap:
--   * The advisory lock is correct only under READ COMMITTED (every app path). A REPEATABLE READ or
--     SERIALIZABLE writer keeps the snapshot from the start of its transaction, so after waiting on
--     the lock it can still count 9 and pass. Manual writers at those levels are not serialized.
--   * An UPDATE locks its row before it takes the advisory lock; an INSERT takes the advisory lock
--     first. One transaction that inserts a key and later reactivates another can deadlock with a
--     concurrent reactivation in the same org. Postgres detects it and aborts one side.
--   * INSERT ... ON CONFLICT DO UPDATE runs the BEFORE INSERT trigger on the proposed row first, so
--     at the cap it fails even when it would resolve to an update of an existing key. No app code
--     upserts api_keys.
--
-- Rollback:
--   DROP TRIGGER api_keys_enforce_active_key_limit ON public.api_keys;
--   DROP FUNCTION public.api_keys_enforce_active_key_limit();
--   SELECT cron.unschedule('cron-api-key-rate-limits-cleanup');
--   DROP FUNCTION public.cron_api_key_rate_limits_cleanup();
--   DROP TABLE public.api_key_rate_limits;
--   DROP TRIGGER api_keys_guard_rate_limit_per_minute ON public.api_keys;
--   DROP FUNCTION public.api_keys_guard_rate_limit_per_minute();
--   ALTER TABLE public.api_keys DROP COLUMN rate_limit_per_minute;

SET lock_timeout = '2s';
SET statement_timeout = '30s';

ALTER TABLE public.api_keys
  ADD COLUMN rate_limit_per_minute integer
  CONSTRAINT api_keys_rate_limit_per_minute_range CHECK (rate_limit_per_minute BETWEEN 1 AND 10000);

COMMENT ON COLUMN public.api_keys.rate_limit_per_minute IS
  'Per-key API abuse limit in requests per 1-minute window, 1 to 10000. NULL = the default (600). Set higher by hand for first-party camp-site keys (ADR-136). Only postgres and service_role may set it (trigger api_keys_guard_rate_limit_per_minute).';

-- SECURITY INVOKER (the default), so current_user is the role running the INSERT or UPDATE:
-- 'authenticated' through PostgREST, 'rls_client' through dbRls, 'postgres' through dbAdmin and the
-- SQL editor.
CREATE OR REPLACE FUNCTION public.api_keys_guard_rate_limit_per_minute()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN NEW;
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.rate_limit_per_minute IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.rate_limit_per_minute IS DISTINCT FROM OLD.rate_limit_per_minute) THEN
    RAISE EXCEPTION 'api_keys.rate_limit_per_minute can only be set by the service role'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.api_keys_guard_rate_limit_per_minute() FROM PUBLIC, anon, authenticated, rls_client;

CREATE TRIGGER api_keys_guard_rate_limit_per_minute
  BEFORE INSERT OR UPDATE ON public.api_keys
  FOR EACH ROW EXECUTE FUNCTION public.api_keys_guard_rate_limit_per_minute();

-- Active-key cap (see header). 10 active keys per org; keep in step with the application constant
-- (MAX_ACTIVE_API_KEYS_PER_ORG). SECURITY DEFINER so the count sees every key in the org, not only
-- the rows the caller's RLS policies expose; search_path is empty and every name is qualified.
CREATE OR REPLACE FUNCTION public.api_keys_enforce_active_key_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  max_active_keys CONSTANT integer := 10; -- MAX_ACTIVE_API_KEYS_PER_ORG
  active_count integer;
BEGIN
  -- Only a row that is active after this write can push the org over the cap.
  IF NEW.revoked_at IS NOT NULL OR (NEW.expires_at IS NOT NULL AND NEW.expires_at <= pg_catalog.now()) THEN
    RETURN NEW;
  END IF;
  -- An UPDATE that keeps an already-active key active in the same org adds nothing.
  IF TG_OP = 'UPDATE'
     AND OLD.org_id = NEW.org_id
     AND OLD.revoked_at IS NULL
     AND (OLD.expires_at IS NULL OR OLD.expires_at > pg_catalog.now()) THEN
    RETURN NEW;
  END IF;

  -- Serialize per org: a second writer waits here until the first commits, then its count (a new
  -- snapshot under READ COMMITTED) includes the first writer's row. Two-key form, with the first key
  -- naming this lock, so it cannot collide with a single-key hashtext() lock elsewhere.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('api_keys_active_key_limit'),
    pg_catalog.hashtext(NEW.org_id::text)
  );

  SELECT pg_catalog.count(*) INTO active_count
  FROM public.api_keys k
  WHERE k.org_id = NEW.org_id
    AND k.id IS DISTINCT FROM NEW.id
    AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at > pg_catalog.now());

  IF active_count >= max_active_keys THEN
    RAISE EXCEPTION 'api key limit reached: an organization may have at most % active keys', max_active_keys
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'api_keys_active_key_limit',
            HINT = 'Revoke an existing key before creating another.';
  END IF;
  RETURN NEW;
END;
$$;

-- Hygiene for a SECURITY DEFINER function. A trigger function cannot be called directly (not even
-- as an RPC), and firing a trigger does not check EXECUTE, so writes through PostgREST and dbRls
-- are unaffected.
REVOKE ALL ON FUNCTION public.api_keys_enforce_active_key_limit() FROM PUBLIC, anon, authenticated, rls_client;

CREATE TRIGGER api_keys_enforce_active_key_limit
  BEFORE INSERT OR UPDATE OF revoked_at, expires_at, org_id ON public.api_keys
  FOR EACH ROW EXECUTE FUNCTION public.api_keys_enforce_active_key_limit();

CREATE TABLE public.api_key_rate_limits (
  key_id uuid NOT NULL REFERENCES public.api_keys (id) ON DELETE CASCADE,
  bucket text NOT NULL CONSTRAINT api_key_rate_limits_bucket_length CHECK (char_length(bucket) BETWEEN 1 AND 64),
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (key_id, bucket, window_start)
);

-- For the cleanup cron's range scan; the PK leads with key_id and cannot serve it.
CREATE INDEX idx_api_key_rate_limits_window_start
  ON public.api_key_rate_limits USING btree (window_start);

ALTER TABLE public.api_key_rate_limits OWNER TO postgres;

REVOKE ALL ON TABLE public.api_key_rate_limits FROM PUBLIC, anon, authenticated, rls_client;
GRANT ALL ON TABLE public.api_key_rate_limits TO postgres;
GRANT ALL ON TABLE public.api_key_rate_limits TO service_role;

ALTER TABLE public.api_key_rate_limits ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.api_key_rate_limits IS
  'Per-API-key request counters in fixed 1-minute windows, one row per key, bucket and window (ADR-136). Server-only (dbAdmin). Rows older than 2 minutes are purged every minute by cron-api-key-rate-limits-cleanup.';

-- Cleanup: same shape and 2-minute retention as cron_rate_limits_cleanup().
CREATE OR REPLACE FUNCTION public.cron_api_key_rate_limits_cleanup()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM public.api_key_rate_limits WHERE window_start < now() - interval '2 minutes';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RAISE LOG 'cron:api-key-rate-limits-cleanup: deleted % rows', deleted_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:api-key-rate-limits-cleanup FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- SECURITY DEFINER: a stray EXECUTE grant would let any role bulk-delete counters as postgres.
REVOKE ALL ON FUNCTION public.cron_api_key_rate_limits_cleanup() FROM PUBLIC, anon, authenticated, rls_client;
GRANT EXECUTE ON FUNCTION public.cron_api_key_rate_limits_cleanup() TO postgres, service_role;

SELECT cron.unschedule('cron-api-key-rate-limits-cleanup')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-api-key-rate-limits-cleanup');

SELECT cron.schedule(
  'cron-api-key-rate-limits-cleanup',
  '* * * * *',
  $$SELECT public.cron_api_key_rate_limits_cleanup()$$
);
