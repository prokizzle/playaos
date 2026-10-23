-- Stop members from writing their own privilege columns.
--
-- profiles_update_own (00028:31) is:
--     FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid())
-- Both clauses constrain WHICH ROW may be written; neither constrains WHICH
-- COLUMNS. `authenticated` holds table- and column-level UPDATE on profiles in
-- production, and no trigger guards the privilege columns — the only BEFORE
-- UPDATE triggers on profiles are profiles_updated_at (timestamp) and
-- trg_check_application_profile_sync, which is BEFORE UPDATE OF status and
-- never inspects role.
--
-- So any authenticated member could issue, using the publishable key already in
-- their browser bundle:
--
--     PATCH /rest/v1/profiles?id=eq.<their own uuid>
--     {"role":"admin","is_developer":true,"admin_roles":["super_admin"]}
--
-- is_admin() is SECURITY DEFINER over a LIVE row read, so every is_admin()
-- policy in the schema flips on the next statement — no token refresh needed.
-- The middleware admin gate re-reads the row too, so /admin opens immediately.
-- Reproduced locally: is_admin() went false -> true in one UPDATE.
--
-- WHY A TRIGGER AND NOT JUST COLUMN PRIVILEGES
--
-- RLS cannot express this: WITH CHECK cannot reference OLD, so "these columns
-- are unchanged" is not a writable policy predicate.
--
-- Column-level REVOKE does express it, but it is not durable. `GRANT UPDATE ON
-- profiles TO authenticated` — no column list — re-grants every column and
-- silently undoes the REVOKE. Supabase applies blanket grants of that shape,
-- and so does any migration that adds a column and re-grants generously. A
-- protection that a later unrelated GRANT can switch off without erroring is
-- not a protection. Verified by probe: with the REVOKE applied, a subsequent
-- table-level GRANT restored the escalation in full.
--
-- The trigger cannot be granted around. It is the load-bearing control; the
-- REVOKEs below are kept as a cheap second layer that also produces a clearer
-- error for honest callers.

CREATE OR REPLACE FUNCTION public.prevent_privilege_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  -- Only end-user sessions are constrained. Every legitimate writer of these
  -- columns (admin/members/actions.ts, members/import-actions.ts,
  -- api/admin/members/*) goes through createServiceClient(); migrations and
  -- maintenance run as postgres, where auth.role() is null.
  IF auth.role() IS DISTINCT FROM 'authenticated' AND auth.role() IS DISTINCT FROM 'anon' THEN
    RETURN NEW;
  END IF;

  IF NEW.role         IS DISTINCT FROM OLD.role
     OR NEW.admin_roles  IS DISTINCT FROM OLD.admin_roles
     OR NEW.is_developer IS DISTINCT FROM OLD.is_developer
     OR NEW.status       IS DISTINCT FROM OLD.status
     OR NEW.id           IS DISTINCT FROM OLD.id
  THEN
    RAISE EXCEPTION
      'role, admin_roles, is_developer, status and id are admin-managed and cannot be set by an end-user session'
      USING ERRCODE = '42501';  -- insufficient_privilege
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_prevent_privilege_self_escalation ON public.profiles;

CREATE TRIGGER profiles_prevent_privilege_self_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_privilege_self_escalation();

-- Second layer. Not sufficient alone (see above), but it costs nothing and
-- rejects the write earlier, with a column-specific message.
--
-- service_role deliberately keeps its grant: rolbypassrls skips RLS *policies*,
-- not column privileges, so revoking from it would break every admin write.
REVOKE UPDATE (role, admin_roles, is_developer, status, id) ON public.profiles FROM authenticated;
REVOKE UPDATE (role, admin_roles, is_developer, status, id) ON public.profiles FROM anon;
