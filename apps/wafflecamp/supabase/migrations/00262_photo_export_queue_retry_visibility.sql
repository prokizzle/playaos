-- Restore long photo export queue visibility now that transient failures
-- explicitly enqueue a fresh retry message instead of waiting for VT expiry.
CREATE OR REPLACE FUNCTION public.photo_export_queue_read(n integer DEFAULT 1)
RETURNS TABLE (
  msg_id bigint,
  read_ct integer,
  enqueued_at timestamp with time zone,
  vt timestamp with time zone,
  message jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
  SELECT msg_id, read_ct, enqueued_at, vt, message
  FROM pgmq.read('photo_export', 3600, n);
$$;

REVOKE ALL ON FUNCTION public.photo_export_queue_read(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.photo_export_queue_read(integer) TO service_role;
