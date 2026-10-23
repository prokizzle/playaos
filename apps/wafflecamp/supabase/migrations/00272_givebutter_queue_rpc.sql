DROP FUNCTION IF EXISTS public.givebutter_queue_read(text, integer);
DROP FUNCTION IF EXISTS public.givebutter_queue_read(text, integer, integer);

CREATE OR REPLACE FUNCTION public.givebutter_queue_read(
  target_queue text,
  n integer DEFAULT 10,
  vt_seconds integer DEFAULT 300
)
RETURNS TABLE (
  msg_id bigint,
  read_ct integer,
  enqueued_at timestamp with time zone,
  vt timestamp with time zone,
  message jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
BEGIN
  IF target_queue <> ALL(ARRAY['gb_webhook_replay', 'gb_refund_apply', 'gb_orphan_code_cleanup']) THEN
    RAISE EXCEPTION 'Unsupported Givebutter queue: %', target_queue;
  END IF;

  RETURN QUERY
    SELECT q.msg_id, q.read_ct, q.enqueued_at, q.vt, q.message
    FROM pgmq.read(target_queue, vt_seconds, n) AS q;
END;
$$;

REVOKE ALL ON FUNCTION public.givebutter_queue_read(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.givebutter_queue_read(text, integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.givebutter_queue_delete(
  target_queue text,
  msg_id bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
BEGIN
  IF target_queue <> ALL(ARRAY['gb_webhook_replay', 'gb_refund_apply', 'gb_orphan_code_cleanup']) THEN
    RAISE EXCEPTION 'Unsupported Givebutter queue: %', target_queue;
  END IF;

  RETURN pgmq.delete(target_queue, msg_id);
END;
$$;

REVOKE ALL ON FUNCTION public.givebutter_queue_delete(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.givebutter_queue_delete(text, bigint) TO service_role;
