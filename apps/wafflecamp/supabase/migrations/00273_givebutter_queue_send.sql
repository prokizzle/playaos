CREATE OR REPLACE FUNCTION public.givebutter_queue_send(
  target_queue text,
  payload jsonb
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
BEGIN
  IF target_queue <> ALL(ARRAY['gb_webhook_replay', 'gb_refund_apply', 'gb_orphan_code_cleanup']) THEN
    RAISE EXCEPTION 'Unsupported Givebutter queue: %', target_queue;
  END IF;

  RETURN pgmq.send(target_queue, payload);
END;
$$;

REVOKE ALL ON FUNCTION public.givebutter_queue_send(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.givebutter_queue_send(text, jsonb) TO service_role;
