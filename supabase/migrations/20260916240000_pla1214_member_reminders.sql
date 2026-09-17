-- PLA-1214: Per-camp weekly member reminders on the ADR-089 Node path.
--
-- Org-scoped per-type toggles (default off) replace camp_settings.cron_reminders_enabled
-- / getDefaultOrgId. reminder_sends is the weekly send ledger so a rerun never re-sends.
-- cron_member_reminders() ships unarmed — arming is a separate follow-up.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.reminder_settings (
  org_id     uuid        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  type       text        NOT NULL,
  enabled    boolean     NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, type),
  CONSTRAINT reminder_settings_type_check CHECK (type = ANY (ARRAY[
    'payment'::text,
    'onboarding'::text,
    'documents'::text,
    'logistics_undecided'::text,
    'photo_avatar'::text,
    'photo_fullsize'::text,
    'attendance_nudge'::text
  ]))
);

COMMENT ON TABLE public.reminder_settings IS
  'Per-camp, per-type weekly reminder toggles (PLA-1214). Default off; no seed rows — Node upserts on first read/write.';

CREATE TABLE IF NOT EXISTS public.reminder_sends (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  org_id     uuid        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  type       text        NOT NULL,
  profile_id uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  iso_week   text        NOT NULL,
  sent_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reminder_sends_type_check CHECK (type = ANY (ARRAY[
    'payment'::text,
    'onboarding'::text,
    'documents'::text,
    'logistics_undecided'::text,
    'photo_avatar'::text,
    'photo_fullsize'::text,
    'attendance_nudge'::text
  ])),
  CONSTRAINT reminder_sends_iso_week_check CHECK (iso_week ~ '^[0-9]{4}-W[0-9]{2}$'),
  CONSTRAINT reminder_sends_org_type_profile_week_key UNIQUE (org_id, type, profile_id, iso_week)
);

COMMENT ON TABLE public.reminder_sends IS
  'Weekly send ledger for member reminders (PLA-1214). Unique on (org, type, profile, ISO week).';

CREATE INDEX IF NOT EXISTS idx_reminder_sends_org_week
  ON public.reminder_sends (org_id, iso_week);

ALTER TABLE public.reminder_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_sends ENABLE ROW LEVEL SECURITY;

CREATE POLICY reminder_settings_select_org
  ON public.reminder_settings
  FOR SELECT TO authenticated
  USING (org_id = public.current_org_id());

-- Writes match the portal action: super_admin only (not every current_is_org_admin).
CREATE POLICY reminder_settings_insert_super_admin
  ON public.reminder_settings
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = reminder_settings.org_id
        AND p.role = 'super_admin'
    )
  );

CREATE POLICY reminder_settings_update_super_admin
  ON public.reminder_settings
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = reminder_settings.org_id
        AND p.role = 'super_admin'
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = reminder_settings.org_id
        AND p.role = 'super_admin'
    )
  );

CREATE POLICY reminder_sends_select_admin
  ON public.reminder_sends
  FOR SELECT TO authenticated
  USING (org_id = public.current_org_id() AND public.current_is_org_admin(org_id));

-- Job writes via dbAdmin; no authenticated write policy on reminder_sends.

DELETE FROM public.camp_settings WHERE key = 'cron_reminders_enabled';

CREATE OR REPLACE FUNCTION public.cron_member_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public._invoke_scheduled_job('member-reminders');
END;
$$;

COMMENT ON FUNCTION public.cron_member_reminders() IS
  'ADR-089 invoker for member-reminders. Not scheduled until arming; PLA-1214 ships the function only.';

REVOKE ALL ON FUNCTION public.cron_member_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_member_reminders() TO service_role;
