-- RPC: get_webhook_failure_digest
-- Returns grouped webhook failure counts with recent event samples for the cron alert digest.
-- Used by /api/cron/webhook-alerts to replace a Drizzle raw SQL query.
CREATE OR REPLACE FUNCTION get_webhook_failure_digest(cutoff_ts timestamptz)
RETURNS TABLE (
  provider text,
  failure_count int,
  recent_events jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(wl.provider, 'unknown') AS provider,
    COUNT(*)::int AS failure_count,
    (
      SELECT jsonb_agg(sub ORDER BY sub.created_at DESC)
      FROM (
        SELECT w2.event_type, w2.error_message, w2.created_at
        FROM webhook_logs w2
        WHERE w2.provider IS NOT DISTINCT FROM wl.provider
          AND w2.processing_status = 'failed'
          AND w2.created_at >= cutoff_ts
        ORDER BY w2.created_at DESC
        LIMIT 5
      ) sub
    ) AS recent_events
  FROM webhook_logs wl
  WHERE wl.processing_status = 'failed'
    AND wl.created_at >= cutoff_ts
  GROUP BY wl.provider
  ORDER BY failure_count DESC;
$$;

REVOKE ALL ON FUNCTION get_webhook_failure_digest(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_webhook_failure_digest(timestamptz) TO service_role;
