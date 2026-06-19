-- PLA-328: Configure Database Webhook trigger for member status changes.
-- Uses pg_net to POST to the API endpoint whenever profiles.status is updated.
-- Decouples email notifications from the HTTP request path so bulk operations
-- and migrations trigger the same side effects as manual approval flows.

-- Trigger function: POSTs the record change to the webhook handler.
-- Only fires on actual status transitions (OLD.status != NEW.status).
CREATE OR REPLACE FUNCTION public.handle_member_status_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  webhook_url text;
  webhook_secret text;
  request_id bigint;
BEGIN
  -- Only fire on status transitions
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  SELECT current_setting('app.webhook_endpoint', true) INTO webhook_url;
  SELECT current_setting('app.webhook_secret', true) INTO webhook_secret;

  IF webhook_url IS NULL THEN
    RAISE WARNING 'app.webhook_endpoint not configured — webhook skipped';
    RETURN NEW;
  END IF;

  -- pg_net.http_post returns a request_id on success.
  -- The webhook handler is idempotent per (member_id, status, occurred_at).
  SELECT net.http_post(
    url := webhook_url || '/api/webhooks/db/member-status',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-supabase-webhook-secret', COALESCE(webhook_secret, '')
    ),
    body := jsonb_build_object(
      'type', TG_OP,
      'table', TG_TABLE_NAME,
      'schema', TG_TABLE_SCHEMA,
      'record', row_to_json(NEW),
      'old_record', row_to_json(OLD)
    )::text,
    timeout_milliseconds := 5000
  ) INTO request_id;

  RETURN NEW;
END;
$$;

-- Attach trigger to profiles table
DROP TRIGGER IF EXISTS trg_member_status_change ON profiles;
CREATE TRIGGER trg_member_status_change
  AFTER UPDATE OF status ON profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_member_status_change();
