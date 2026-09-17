-- PLA-1215: Per-camp scheduled kitchen briefing on the ADR-089 Node path.
--
-- Opt-in + recipient replace Waffles' KITCHEN_LEAD_EMAIL env. kitchen_briefing_sends
-- is the (org, camp-local date) ledger so a rerun never re-sends or re-bills the AI call.
-- cron_kitchen_briefing() ships unarmed — arming is a separate follow-up.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.kitchen_briefing_settings (
  org_id           uuid        PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  enabled          boolean     NOT NULL DEFAULT false,
  recipient_email  text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kitchen_briefing_settings_recipient_email_check CHECK (
    recipient_email IS NULL OR length(trim(recipient_email)) > 0
  )
);

COMMENT ON TABLE public.kitchen_briefing_settings IS
  'Per-camp kitchen briefing opt-in + recipient (PLA-1215). Default off; null recipient emails all org admins.';

CREATE TABLE IF NOT EXISTS public.kitchen_briefing_sends (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  org_id         uuid        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  briefing_date  date        NOT NULL,
  claimed_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kitchen_briefing_sends_org_date_key UNIQUE (org_id, briefing_date)
);

COMMENT ON TABLE public.kitchen_briefing_sends IS
  'Daily claim ledger for kitchen briefings (PLA-1215). Unique on (org, camp-local date); claimed_at is claim time before AI, not delivery confirmation.';

-- Unique (org_id, briefing_date) already provides the btree used by claim lookups; no second index.

ALTER TABLE public.kitchen_briefing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitchen_briefing_sends ENABLE ROW LEVEL SECURITY;

-- Settings include recipient_email; restrict reads to org admins (portal UI is super_admin-only).
CREATE POLICY kitchen_briefing_settings_select_admin
  ON public.kitchen_briefing_settings
  FOR SELECT TO authenticated
  USING (org_id = public.current_org_id() AND public.current_is_org_admin(org_id));

-- Writes match the portal action: super_admin only.
CREATE POLICY kitchen_briefing_settings_insert_super_admin
  ON public.kitchen_briefing_settings
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = kitchen_briefing_settings.org_id
        AND p.role = 'super_admin'
    )
  );

CREATE POLICY kitchen_briefing_settings_update_super_admin
  ON public.kitchen_briefing_settings
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = kitchen_briefing_settings.org_id
        AND p.role = 'super_admin'
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = kitchen_briefing_settings.org_id
        AND p.role = 'super_admin'
    )
  );

CREATE POLICY kitchen_briefing_sends_select_admin
  ON public.kitchen_briefing_sends
  FOR SELECT TO authenticated
  USING (org_id = public.current_org_id() AND public.current_is_org_admin(org_id));

-- Job writes via dbAdmin; no authenticated write policy on kitchen_briefing_sends.

CREATE OR REPLACE FUNCTION public.cron_kitchen_briefing()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public._invoke_scheduled_job('kitchen-briefing');
END;
$$;

COMMENT ON FUNCTION public.cron_kitchen_briefing() IS
  'ADR-089 invoker for kitchen-briefing. Not scheduled until arming; PLA-1215 ships the function only.';

REVOKE ALL ON FUNCTION public.cron_kitchen_briefing() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_kitchen_briefing() TO service_role;
