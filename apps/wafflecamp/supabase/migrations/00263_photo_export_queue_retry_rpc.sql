CREATE OR REPLACE FUNCTION public.photo_export_queue_retry(old_msg_id bigint, payload jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
DECLARE
  new_msg_id bigint;
  deleted boolean;
BEGIN
  SELECT pgmq.send('photo_export', payload) INTO new_msg_id;
  SELECT pgmq.delete('photo_export', old_msg_id) INTO deleted;

  IF NOT deleted THEN
    RAISE WARNING 'Failed to delete photo export queue message % during retry', old_msg_id;
  END IF;

  RETURN new_msg_id;
END;
$$;

REVOKE ALL ON FUNCTION public.photo_export_queue_retry(bigint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.photo_export_queue_retry(bigint, jsonb) TO service_role;
