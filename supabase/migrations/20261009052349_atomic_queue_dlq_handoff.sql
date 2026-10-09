SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- A failed/ambiguous handoff must leave both queues and the replay claim unchanged.
CREATE OR REPLACE FUNCTION public.pgmq_move_to_dlq(
  queue_name text, msg_id bigint, reason text, retry_count integer
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  source_message jsonb;
  row_count bigint;
  replay_log public.webhook_logs%ROWTYPE;
  dlq_name text;
BEGIN
  IF queue_name IS NULL OR queue_name !~ '^playaos_[a-z_]+_queue$' THEN
    RAISE EXCEPTION 'Invalid source queue';
  END IF;
  dlq_name := regexp_replace(queue_name, '_queue$', '_dlq');
  EXECUTE format('SELECT message FROM pgmq.%I WHERE msg_id = $1 FOR UPDATE', 'q_' || queue_name)
    INTO source_message USING msg_id;
  GET DIAGNOSTICS row_count = ROW_COUNT;
  IF row_count = 0 THEN RETURN false; END IF;

  IF queue_name = 'playaos_givebutter_replay_queue'
    AND source_message->>'orgId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND source_message->>'webhookLogId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT * INTO replay_log FROM public.webhook_logs
      WHERE id = (source_message->>'webhookLogId')::uuid
        AND org_id = (source_message->>'orgId')::uuid FOR UPDATE;
    IF FOUND AND replay_log.processing_status IS DISTINCT FROM 'processed'
      AND replay_log.payload->>'playaos_replay_state' = 'queued'
      AND (CASE WHEN jsonb_typeof(source_message->'replayVersion') = 'number'
        THEN replay_log.payload->'playaos_replay_version' = source_message->'replayVersion'
        ELSE replay_log.payload->>'playaos_replay_claim_id' = msg_id::text END) THEN
      IF (replay_log.payload->>'playaos_replay_dispatch_until')::timestamptz > clock_timestamp() THEN
        RAISE EXCEPTION 'Cannot release exhausted replay while dispatch is in progress';
      END IF;
      UPDATE public.webhook_logs SET
        payload = replay_log.payload || jsonb_build_object('playaos_replay_state', 'failed'),
        processing_status = 'failed', error_message = 'Replay retries exhausted: ' || reason
        WHERE id = replay_log.id AND org_id = replay_log.org_id;
    END IF;
  END IF;

  PERFORM pgmq.send(dlq_name, coalesce(source_message, '{}'::jsonb) ||
    jsonb_build_object('retryCount', retry_count, 'error', reason, 'failedAt', clock_timestamp()));
  IF NOT pgmq.delete(queue_name, msg_id) THEN
    RAISE EXCEPTION 'Source message disappeared during DLQ handoff';
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.pgmq_move_to_dlq(text, bigint, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pgmq_move_to_dlq(text, bigint, text, integer) TO service_role;
