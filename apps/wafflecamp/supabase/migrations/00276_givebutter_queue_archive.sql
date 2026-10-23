CREATE OR REPLACE FUNCTION public.givebutter_queue_archive(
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

  RETURN pgmq.archive(target_queue, msg_id);
END;
$$;

REVOKE ALL ON FUNCTION public.givebutter_queue_archive(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.givebutter_queue_archive(text, bigint) TO service_role;
