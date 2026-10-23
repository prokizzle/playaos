-- Fix email_queue_read return typing for databases that already applied
-- 00249 with SETOF pgmq.message_record. DROP is intentional because
-- CREATE OR REPLACE cannot change a PostgreSQL function return type.
DROP FUNCTION IF EXISTS public.email_queue_read(integer);

CREATE OR REPLACE FUNCTION public.email_queue_read(n integer DEFAULT 5)
RETURNS TABLE (
  msg_id bigint,
  read_ct integer,
  enqueued_at timestamp with time zone,
  vt timestamp with time zone,
  message jsonb,
  headers jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
  SELECT msg_id, read_ct, enqueued_at, vt, message, headers
  FROM pgmq.read('email_send', 90, n);
$$;

REVOKE ALL ON FUNCTION public.email_queue_read(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.email_queue_read(integer) TO service_role;
