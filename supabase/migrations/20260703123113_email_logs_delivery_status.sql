-- PLA-798: SES delivery-event ingestion — email_logs status columns + apply RPC
set lock_timeout = '2s';
set statement_timeout = '60s';

ALTER TABLE public.email_logs
  ADD COLUMN IF NOT EXISTS ses_message_id text,
  ADD COLUMN IF NOT EXISTS status         text NOT NULL DEFAULT 'sent',
  ADD COLUMN IF NOT EXISTS delivered_at   timestamptz,
  ADD COLUMN IF NOT EXISTS bounced_at     timestamptz,
  ADD COLUMN IF NOT EXISTS complained_at  timestamptz,
  ADD COLUMN IF NOT EXISTS bounce_type    text;  -- 'Permanent' | 'Transient' | 'Undetermined'

-- Unique (partial) so pgmq redelivery can't create duplicate log rows for one SES message.
-- NULLs (Resend override / org-less sends) are excluded and may repeat.
-- Non-concurrent is fine: CONCURRENTLY can't run inside the transactional migration, and
-- IF NOT EXISTS keeps it idempotent; the brief write lock on an additive index is acceptable.
-- squawk-ignore require-concurrent-index-creation
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_logs_ses_message_id
  ON public.email_logs (ses_message_id) WHERE ses_message_id IS NOT NULL;

-- Priority-guarded status apply + suppression, atomic. Returns true iff a row matched.
-- Status priority: terminal (bounced=permanent / complained / rejected) = 5,
-- delivered = 3, deferred (transient bounce) = 2, sent = 1. An update applies only when the
-- incoming priority is STRICTLY greater than the current row's priority, so a late Delivery
-- cannot overwrite a terminal status, a transient bounce cannot clobber a delivery, and one
-- terminal status (e.g. a Complaint) cannot flip an already-terminal row (e.g. a Bounce).
-- Suppression (below) still runs regardless of the status guard.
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
      INSERT INTO public.suppressed_addresses (address, org_id, source_email_id, reason)
      VALUES (r, v_org, v_id,
              CASE WHEN p_status = 'complained' THEN 'complaint' ELSE 'hard_bounce' END)
      ON CONFLICT (address, org_id) DO NOTHING;
    END LOOP;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_ses_event(text,text,int,timestamptz,timestamptz,timestamptz,text,boolean,text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_ses_event(text,text,int,timestamptz,timestamptz,timestamptz,text,boolean,text[]) TO service_role;
