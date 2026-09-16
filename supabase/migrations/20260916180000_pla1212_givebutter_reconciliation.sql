-- PLA-1212: Givebutter transaction reconciliation on the ADR-089 Node path.
--
-- Marker table for once-only alerts (unmatched txns, false refunds, inactive
-- mapped campaigns) and refund-enqueue de-duplication. The Node job itself is
-- registered in services/api; this migration adds cron_givebutter_reconciliation()
-- but does NOT schedule it — arming is a separate follow-up (same pattern as
-- email-retry / PLA-1211).

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.transaction_reconciliation_skipped (
  org_id         uuid        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  marker_key     text        NOT NULL,
  reason         text        NOT NULL,
  first_seen_at  timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz NOT NULL DEFAULT now(),
  alert_sent     boolean     NOT NULL DEFAULT false,
  PRIMARY KEY (org_id, marker_key)
);

COMMENT ON TABLE public.transaction_reconciliation_skipped IS
  'Once-only markers for Givebutter reconciliation alerts and refund enqueue de-dupe (PLA-1212). marker_key is unmatched:<txnId>, false_refund:<txnId>, campaign:<id>, or refund:<txnId>.';

ALTER TABLE public.transaction_reconciliation_skipped ENABLE ROW LEVEL SECURITY;

CREATE POLICY transaction_reconciliation_skipped_select_org
  ON public.transaction_reconciliation_skipped
  FOR SELECT TO authenticated
  USING (org_id = public.current_org_id());

-- dbAdmin / service_role bypasses RLS; no write policy for authenticated.

CREATE OR REPLACE FUNCTION public.cron_givebutter_reconciliation()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Ungated: every armed tick should POST. Camps without integrations no-op in Node.
  PERFORM public._invoke_scheduled_job('givebutter-reconciliation');
END;
$$;

COMMENT ON FUNCTION public.cron_givebutter_reconciliation() IS
  'ADR-089 invoker for givebutter-reconciliation. Not scheduled until arming; PLA-1212 ships the function only.';

REVOKE ALL ON FUNCTION public.cron_givebutter_reconciliation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_givebutter_reconciliation() TO service_role;
