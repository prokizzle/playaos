-- Migration: Email Queue via pgmq
-- Adds pgmq email_send queue and a single public RPC wrapper for enqueueing.
-- Replaces the QStash-based queue that was removed when QStash was decommissioned.
--
-- Publisher:  src/lib/queue/email-queue.ts  (calls email_queue_send)
-- Consumer:   supabase/functions/email-drain — configured as a Supabase Queue Worker
--             in the Dashboard (Queues → email_send → Add Worker → email-drain).
--             The worker delivers one message per invocation; return 2xx to ack,
--             non-2xx to nack (message retries after the visibility timeout).

CREATE EXTENSION IF NOT EXISTS pgmq;

-- Create the email_send queue (handles both pgmq API variants across versions)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'pgmq' AND p.proname = 'create_queue'
  ) THEN
    PERFORM pgmq.create_queue('email_send');
  ELSE
    PERFORM pgmq.create('email_send');
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Enqueue wrapper — only this one is needed; ack/nack are handled automatically
-- by the Queue Worker (2xx = delete, non-2xx = return to queue after VT).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.email_queue_send(payload jsonb)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = pgmq, public
AS $$
  SELECT pgmq.send('email_send', payload);
$$;

REVOKE ALL ON FUNCTION public.email_queue_send(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.email_queue_send(jsonb) TO service_role;
