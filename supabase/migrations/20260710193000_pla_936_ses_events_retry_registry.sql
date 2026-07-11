-- PLA-936: feed SES delivery events into the email_retries registry.
-- apply_ses_event already updates email_logs (priority-guarded) and suppresses hard
-- bounces / complaints. This extends it, keeping the same signature, so the SES event
-- consumer needs no change:
--   * hard bounce / complaint -> mark any in-flight retry row hard_bounced / complained
--     (stop chasing a now-dead address; suppression is already handled above).
--   * soft bounce (deferred)  -> reschedule an existing pending retry so the cron re-sends
--     shortly. email_logs stores no re-sendable content, so only pre-existing rows (from a
--     consumer-failure enqueue) are rescheduled — none are created here.
-- Correlation: the resolved email_logs row (email_log_id) OR recipient+org, since
-- consumer-failure rows carry no email_log_id. Case-insensitive on the address.
set lock_timeout = '2s';
set statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.apply_ses_event(
  p_message_id    text,
  p_status        text,
  p_priority      int,
  p_delivered_at  timestamptz,
  p_bounced_at    timestamptz,
  p_complained_at timestamptz,
  p_bounce_type   text,
  p_suppress      boolean,
  p_recipients    text[]
) RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''  -- all app objects are schema-qualified; pre-empts the mutable-search_path advisor
AS $$
DECLARE
  v_id  uuid;
  v_org uuid;
  r text;
BEGIN
  SELECT id, org_id
    INTO v_id, v_org
    FROM public.email_logs
   WHERE ses_message_id = p_message_id
   LIMIT 1;

  IF v_id IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.email_logs
     SET status        = p_status,
         delivered_at  = COALESCE(p_delivered_at,  delivered_at),
         bounced_at    = COALESCE(p_bounced_at,    bounced_at),
         complained_at = COALESCE(p_complained_at, complained_at),
         bounce_type   = COALESCE(p_bounce_type,   bounce_type)
   WHERE id = v_id
     AND CASE status
           WHEN 'complained' THEN 5 WHEN 'bounced' THEN 5 WHEN 'rejected' THEN 5
           WHEN 'delivered'  THEN 3 WHEN 'deferred' THEN 2 ELSE 1 END < p_priority;

  IF p_suppress THEN
    FOREACH r IN ARRAY COALESCE(p_recipients, ARRAY[]::text[]) LOOP
      -- Normalize to lower+trim to match the portal's suppression checks
      -- (packages/portal-data/src/email/suppression.ts normalize()); storing mixed-case
      -- addresses here would leave isSuppressed() unable to find them and could create
      -- case-only duplicate rows.
      INSERT INTO public.suppressed_addresses (address, org_id, source_email_id, reason)
      VALUES (lower(btrim(r)), v_org, v_id,
              CASE WHEN p_status = 'complained' THEN 'complaint' ELSE 'hard_bounce' END)
      ON CONFLICT (address, org_id) DO NOTHING;
    END LOOP;
  END IF;

  -- PLA-936: propagate the outcome into the retry registry.
  IF p_status IN ('bounced', 'complained') THEN
    -- Terminal for the address: stop any in-flight retries, including ones already
    -- soft_bounced (a later hard bounce/complaint must supersede a soft bounce).
    -- updated_at is set explicitly so the admin Email Delivery page (which sorts/filters
    -- by updated_at) reflects the change even if the moddatetime trigger is ever removed.
    UPDATE public.email_retries
       SET status = CASE WHEN p_status = 'complained' THEN 'complained'::public.email_retry_status
                         ELSE 'hard_bounced'::public.email_retry_status END,
           updated_at = now()
     WHERE org_id = v_org
       AND status IN ('pending', 'in_progress', 'soft_bounced')
       AND (email_log_id = v_id
            OR lower(recipient_address) IN (
                 SELECT lower(x) FROM unnest(COALESCE(p_recipients, ARRAY[]::text[])) AS x
               ));
  ELSIF p_status = 'deferred' THEN
    -- Soft bounce: reschedule an existing retry so the cron re-sends after a short delay.
    -- Leave failure_class unchanged: the retry system represents a transient/retryable
    -- failure as NULL (see retry-enqueue classifyFailure), so writing 'transient' here would
    -- mix semantics with rows that use NULL for the same thing.
    UPDATE public.email_retries
       SET status        = 'pending'::public.email_retry_status,
           next_retry_at = now() + interval '5 minutes',
           updated_at    = now()
     WHERE org_id = v_org
       AND status IN ('pending', 'in_progress', 'soft_bounced')
       AND (email_log_id = v_id
            OR lower(recipient_address) IN (
                 SELECT lower(x) FROM unnest(COALESCE(p_recipients, ARRAY[]::text[])) AS x
               ));
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_ses_event(text,text,int,timestamptz,timestamptz,timestamptz,text,boolean,text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_ses_event(text,text,int,timestamptz,timestamptz,timestamptz,text,boolean,text[]) TO service_role;
