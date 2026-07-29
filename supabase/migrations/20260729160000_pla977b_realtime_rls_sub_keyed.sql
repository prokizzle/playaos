-- PLA-977 follow-up / ADR-061: make the remaining realtime-subscribed tables readable by a
-- browser session, then publish them.
--
-- All six had SELECT policies keyed on `current_org_id()`, which reads a JWT claim that
-- direct session-mode logins never carry (ADR-020/ADR-024 — tenancy comes from the request
-- host, and a multi-camp user has no single correct org_id for a session token). For a
-- browser session those policies matched NOTHING, so every one of these realtime views has
-- silently required a manual refresh since it shipped.
--
-- IMPORTANT: these policies are being made EFFECTIVE for the first time, not merely
-- rewritten. `applications` and `dues_payments` nominally read "any member of the org may
-- select every row" — that has never actually granted anything, so preserving it verbatim
-- would newly expose every application and every dues payment to every member. The
-- visibility below is therefore defined from what each consuming surface needs, not copied
-- from the dormant text.
set lock_timeout = '2s';
set statement_timeout = '20s';

-- Admin check, SECURITY DEFINER for the same reason current_profile_ids_in_org is: RLS
-- applies inside a policy's subqueries, so a plain lookup against `profiles` here would be
-- filtered by `profiles_select` — which is itself org-claim-keyed and therefore empty for
-- exactly the sessions this must serve.
--
-- Safe by construction: no argument beyond the org, derives from the caller's own `sub`,
-- and can only report on the caller's own profile.
-- MIRRORS requireAdminContext (packages/portal-auth/src/context.ts:22-37) exactly. That
-- function admits three kinds of admin, and checking only `role` would lock out two of
-- them — including the interviewer-type sub-role admins who use the application activity
-- feed most:
--
--   1. role IN ('admin','super_admin')
--   2. is_developer = true
--   3. ANY non-empty admin_roles entry (finance, interviewer, ...)
--
-- It also requires status IN ('active','approved'), so a deactivated admin loses realtime
-- access the same way they lose page access.
CREATE OR REPLACE FUNCTION public.current_is_org_admin(p_org_id uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.supabase_user_id = public.current_supabase_user_id()
      AND p.org_id = p_org_id
      AND p.status IN ('active', 'approved')
      AND (
        p.role IN ('admin', 'super_admin')
        OR p.is_developer IS TRUE
        -- Must mirror normalizeAdminRoles (packages/portal-auth/src/roles.ts:11-17),
        -- which TRIMS and then keeps only known roles. A bare array_length > 0 would be
        -- catastrophic: profiles.admin_roles DEFAULTS to '{""}' (schema.ts:4801), so every
        -- newly created profile — including every leader-ingested member — would be
        -- admitted as an org admin. No row carries that default today, which is exactly
        -- why it would have gone unnoticed until the next profile was created.
        --
        -- The four role names are duplicated from KNOWN_ADMIN_ROLES; they have been stable
        -- and a drifting extra role fails CLOSED (no realtime), never open.
        OR EXISTS (
          SELECT 1
          FROM unnest(coalesce(p.admin_roles, '{}'::text[])) AS r
          WHERE btrim(r) IN ('finance', 'operations', 'membership', 'scholarship')
        )
      )
  )
$$;

REVOKE ALL ON FUNCTION public.current_is_org_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_is_org_admin(uuid) TO authenticated;

COMMENT ON FUNCTION public.current_is_org_admin(uuid) IS
  'Whether the calling Supabase user is an admin of the given org, by the SAME rule as requireAdminContext: role admin/super_admin, OR is_developer, OR any admin_roles sub-role — and status active/approved. SECURITY DEFINER so RLS on profiles cannot filter it (ADR-061).';


-- ── Admin-only tables ───────────────────────────────────────────────────────────────────
-- These back admin consoles and have no member-facing realtime consumer.

DROP POLICY IF EXISTS checkin_log_select_org ON public.checkin_log;
CREATE POLICY checkin_log_select_admin ON public.checkin_log
  FOR SELECT TO authenticated
  USING (public.current_is_org_admin(org_id));

DROP POLICY IF EXISTS application_audit_logs_select_org ON public.application_audit_logs;
CREATE POLICY application_audit_logs_select_admin ON public.application_audit_logs
  FOR SELECT TO authenticated
  USING (public.current_is_org_admin(org_id));

DROP POLICY IF EXISTS interview_bookings_select_org ON public.interview_bookings;
CREATE POLICY interview_bookings_select_admin ON public.interview_bookings
  FOR SELECT TO authenticated
  USING (public.current_is_org_admin(org_id));

-- `applications` is admin-only DESPITE having a `user_id`: the row carries
-- `interviewer_notes` and `rejection_reason`, and RLS is row-level — granting an applicant
-- their own row would hand them the interviewers' private notes about them. The applicant's
-- own status view is a server-side query selecting specific columns, which bypasses RLS via
-- dbAdmin and is unaffected.
DROP POLICY IF EXISTS applications_select ON public.applications;
CREATE POLICY applications_select_admin ON public.applications
  FOR SELECT TO authenticated
  USING (public.current_is_org_admin(org_id));


-- ── Admin + the owning member ───────────────────────────────────────────────────────────
-- Every column on these rows is already shown to the member it belongs to.

DROP POLICY IF EXISTS dues_payments_select ON public.dues_payments;
CREATE POLICY dues_payments_select_admin_or_own ON public.dues_payments
  FOR SELECT TO authenticated
  USING (
    public.current_is_org_admin(org_id)
    OR user_id = ANY (public.current_profile_ids_in_org(org_id))
  );

DROP POLICY IF EXISTS shift_signups_select_org ON public.shift_signups;
CREATE POLICY shift_signups_select_admin_or_own ON public.shift_signups
  FOR SELECT TO authenticated
  USING (
    public.current_is_org_admin(org_id)
    OR user_id = ANY (public.current_profile_ids_in_org(org_id))
  );


-- ── Publish ─────────────────────────────────────────────────────────────────────────────
-- Now safe: each SELECT policy above is keyed on `sub` and therefore evaluates correctly
-- for a browser session. REPLICA IDENTITY stays DEFAULT (primary key) — no consumer reads
-- OLD values, so FULL would only widen every WAL record.
-- ADD TABLE errors if the table is already a publication member, so each is guarded.
-- The ALTER statements are kept LITERAL rather than built with format(): the RLS audit
-- test greps migrations for `ALTER PUBLICATION supabase_realtime ADD TABLE <name>` to
-- enforce that every published table has a sub-keyed policy, and a dynamic EXECUTE
-- would hide these from it — silently disabling the guard.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'checkin_log'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.checkin_log;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'application_audit_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.application_audit_logs;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'interview_bookings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.interview_bookings;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'applications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.applications;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'dues_payments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.dues_payments;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'shift_signups'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.shift_signups;
  END IF;
END $$;
