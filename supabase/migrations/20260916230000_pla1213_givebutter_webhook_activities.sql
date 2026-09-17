-- PLA-1213: Givebutter failed-webhook import on the ADR-089 Node path.
--
-- Cursor table so each camp resumes mid-backlog instead of restarting at page 1
-- (Waffles' 10-page restart left deep failures unimported). The existing
-- givebutter_webhook_activities table remains the de-dupe store; Drizzle model
-- is added in packages/db. cron_givebutter_webhook_activities() is shipped
-- unarmed — arming is a follow-up after the Edge replay consumer is deployed.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.givebutter_webhook_activity_cursors (
  org_id     uuid        PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  webhook_id text        NOT NULL DEFAULT '',
  next_page  integer     NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT givebutter_webhook_activity_cursors_next_page_check CHECK (next_page >= 1)
);

COMMENT ON TABLE public.givebutter_webhook_activity_cursors IS
  'Per-camp page cursor for Givebutter failed-activity import (PLA-1213). webhook_id must match the current givebutter_integrations.webhook_id or next_page resets to 1.';

ALTER TABLE public.givebutter_webhook_activity_cursors ENABLE ROW LEVEL SECURITY;

CREATE POLICY givebutter_webhook_activity_cursors_select_org
  ON public.givebutter_webhook_activity_cursors
  FOR SELECT TO authenticated
  USING (org_id = public.current_org_id());

-- dbAdmin / service_role bypasses RLS; no write policy for authenticated.

CREATE OR REPLACE FUNCTION public.cron_givebutter_webhook_activities()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Ungated: every armed tick should POST. Camps without webhook_id no-op in Node.
  PERFORM public._invoke_scheduled_job('givebutter-webhook-activities');
END;
$$;

COMMENT ON FUNCTION public.cron_givebutter_webhook_activities() IS
  'ADR-089 invoker for givebutter-webhook-activities. Not scheduled until arming; PLA-1213 ships the function only. Deploy the Edge givebutter-replay slug-URL fix and set Edge secret NEXT_PUBLIC_BASE_DOMAIN (or BASE_DOMAIN) before arming.';

REVOKE ALL ON FUNCTION public.cron_givebutter_webhook_activities() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_givebutter_webhook_activities() TO service_role;
