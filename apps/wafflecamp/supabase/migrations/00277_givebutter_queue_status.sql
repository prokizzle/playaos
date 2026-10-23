DROP FUNCTION IF EXISTS public.givebutter_queue_status();

CREATE OR REPLACE FUNCTION public.givebutter_queue_status()
RETURNS TABLE (
  queue_name text,
  depth bigint,
  max_read_ct integer,
  oldest_enqueued_at timestamp with time zone,
  archived_count bigint,
  latest_archived_at timestamp with time zone
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
  SELECT
    'gb_webhook_replay'::text AS queue_name,
    count(*)::bigint AS depth,
    COALESCE(max(read_ct), 0)::integer AS max_read_ct,
    min(enqueued_at) AS oldest_enqueued_at,
    (SELECT count(*)::bigint FROM pgmq.a_gb_webhook_replay) AS archived_count,
    (SELECT max(archived_at) FROM pgmq.a_gb_webhook_replay) AS latest_archived_at
  FROM pgmq.q_gb_webhook_replay

  UNION ALL

  SELECT
    'gb_refund_apply'::text AS queue_name,
    count(*)::bigint AS depth,
    COALESCE(max(read_ct), 0)::integer AS max_read_ct,
    min(enqueued_at) AS oldest_enqueued_at,
    (SELECT count(*)::bigint FROM pgmq.a_gb_refund_apply) AS archived_count,
    (SELECT max(archived_at) FROM pgmq.a_gb_refund_apply) AS latest_archived_at
  FROM pgmq.q_gb_refund_apply

  UNION ALL

  SELECT
    'gb_orphan_code_cleanup'::text AS queue_name,
    count(*)::bigint AS depth,
    COALESCE(max(read_ct), 0)::integer AS max_read_ct,
    min(enqueued_at) AS oldest_enqueued_at,
    (SELECT count(*)::bigint FROM pgmq.a_gb_orphan_code_cleanup) AS archived_count,
    (SELECT max(archived_at) FROM pgmq.a_gb_orphan_code_cleanup) AS latest_archived_at
  FROM pgmq.q_gb_orphan_code_cleanup;
$$;

REVOKE ALL ON FUNCTION public.givebutter_queue_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.givebutter_queue_status() TO service_role;
