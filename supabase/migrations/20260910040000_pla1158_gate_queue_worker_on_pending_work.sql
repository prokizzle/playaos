-- PLA-1158: only invoke the queue worker when its queue has readable messages.
--
-- Eleven cron jobs call _invoke_queue_worker() on `* * * * *`, so the sender
-- fired ~15,840 HTTP requests a day (11 queues x 1440 minutes) whether or not
-- there was anything to process. Each one boots the process-queue Edge Function,
-- which calls pgmq_read back through PostgREST — so an idle queue still cost a
-- function boot plus a database round trip, once a minute, per queue, forever.
--
-- Measured on 2026-09-10 over 24h: 11,013 function boot/shutdown cycles, and
-- ~10% of the polls already failing to read their own queue —
--   534 x "pgmq_read error: upstream request timeout"
--   520 x "pgmq_read error: canceling statement due to statement timeout" (57014)
-- while Supavisor logged 88 ECHECKOUTTIMEOUT and Postgres logged 45
-- "canceling authentication due to timeout" plus ~3,800 aborted TLS handshakes.
-- The pooler errors are flat around the clock, including the overnight traffic
-- trough, which is what marks the load as cron-driven rather than user-driven.
--
-- The poll is the load, and it was almost always a no-op. Checking the queue
-- in-process first is a scan of a small local table; the thing it replaces is an
-- HTTP round trip, an Edge boot and a PostgREST RPC.
--
-- Latency is unchanged. A message enqueued at T was previously picked up by the
-- next minute's poll; it is now seen by the next minute's EXISTS check and the
-- worker is invoked in that same tick.
--
-- `vt <= now()` is the right predicate, not `count(*) > 0`: pgmq retries by
-- letting a message's visibility timeout lapse, and process-queue relies on that
-- ("visibility timeout expires, message retries naturally"). Messages still
-- invisible are not readable yet, so invoking the worker for them would be the
-- same no-op this change removes — and they become visible, and so gate open, as
-- soon as vt passes.
--
-- The gate is fail-open: it only ever skips a POST it has positively confirmed
-- has no work. Any unexpected condition falls through and POSTs as before, so
-- the downside is bounded by today's behaviour rather than by a stalled queue.
--
-- Not gated here: _invoke_ses_events() (~925/day) polls SES, not a pgmq queue,
-- so it has no local readiness signal to check. process_analytics_queue() and
-- cron_rate_limits_cleanup() run wholly inside the database and issue no HTTP.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public._invoke_queue_worker(queue_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
-- Empty search_path: SECURITY DEFINER + a writable schema in the path invites
-- search-path hijacking. Everything below is schema-qualified, including the
-- pg_catalog builtins the gate calls, so nothing resolves by search order.
SET search_path = ''
AS $$
DECLARE
  v_url text;
  v_key text;
  v_req bigint;
  v_queue_table text;
  v_has_work boolean;
BEGIN
  -- Readiness gate, deliberately FAIL-OPEN: it may only ever skip work it has
  -- positively confirmed is absent. If the queue table cannot be found or the
  -- probe errors for any reason, fall through and POST exactly as before, so
  -- the worst case is today's behaviour for that queue rather than a queue that
  -- silently stops draining. A wrong table name would otherwise strand email
  -- and push indefinitely, which is far worse than the load this removes.
  --
  -- queue_name arrives from hardcoded cron commands, but it is interpolated
  -- into an identifier, so it still goes through to_regclass() for existence
  -- and format(%I) for quoting rather than being trusted.
  BEGIN
    v_queue_table := 'q_playaos_' || queue_name || '_queue';

    IF pg_catalog.to_regclass(pg_catalog.format('%I.%I', 'pgmq', v_queue_table)) IS NOT NULL THEN
      EXECUTE pg_catalog.format(
        'SELECT EXISTS (SELECT 1 FROM pgmq.%I WHERE vt <= pg_catalog.now())',
        v_queue_table
      ) INTO v_has_work;

      IF v_has_work IS NOT TRUE THEN
        RETURN;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Probe failed. Warn and invoke unconditionally.
    --
    -- This warns on every tick the probe keeps failing — once a minute for the
    -- affected queue — and that is intended, not noise to suppress. Reaching
    -- here means a standing invariant is broken (the queue table renamed,
    -- dropped, or no longer readable by this function), which is a defect to
    -- fix rather than a transient to ride out. Because the gate fails open, the
    -- queue keeps draining meanwhile, so the warning is the only signal that
    -- anything is wrong: rate-limiting it would hide a live defect behind the
    -- very fallback that makes it survivable.
    RAISE WARNING '_invoke_queue_worker(%): readiness probe failed (%), invoking anyway', queue_name, SQLERRM;
  END;

  -- LIMIT 1: vault.secrets.name is not unique; a duplicate row must not stop
  -- every queue with a "more than one row" error. ORDER BY created_at DESC
  -- makes the choice deterministic rather than whatever the scan happens to
  -- return first: if a rotation ever leaves two rows behind, the newer secret
  -- is the live one, and picking the older would silently misroute or 401 every
  -- queue. Both names hold exactly one row today (verified 2026-09-10), so this
  -- is a no-op now and a defined outcome later.
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets
    WHERE name = 'project_url' ORDER BY created_at DESC LIMIT 1;
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets
    WHERE name = 'queue_worker_key' ORDER BY created_at DESC LIMIT 1;

  IF nullif(btrim(v_url), '') IS NULL THEN
    RAISE EXCEPTION '_invoke_queue_worker(%): missing Vault secret project_url', queue_name;
  END IF;
  IF nullif(btrim(v_key), '') IS NULL THEN
    RAISE EXCEPTION '_invoke_queue_worker(%): missing Vault secret queue_worker_key', queue_name;
  END IF;

  -- Both headers: Edge Function deploys are manual while migrations auto-apply
  -- on merge (ADR-069 §4), so `apikey` serves the current function build and
  -- `Authorization: Bearer` any environment still on the Bearer-only build.
  SELECT net.http_post(
    url := v_url || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'apikey', v_key,
      'Authorization', 'Bearer ' || v_key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('queue', queue_name),
    timeout_milliseconds := 30000
  ) INTO v_req;

  IF v_req IS NULL THEN
    RAISE EXCEPTION '_invoke_queue_worker(%): pg_net did not enqueue the request', queue_name;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._invoke_queue_worker(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._invoke_queue_worker(text) TO service_role;

COMMENT ON FUNCTION public._invoke_queue_worker(text) IS
  'Invokes the process-queue Edge Function for one pgmq queue, but only when that queue has messages readable now (vt <= now()). Gating added in PLA-1158: the unconditional per-minute poll was ~15,840 no-op Edge invocations a day and the dominant source of database connection churn.';
