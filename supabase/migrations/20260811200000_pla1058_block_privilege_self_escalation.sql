-- PLA-1058: Stop members from writing their own privilege columns.
--
-- Port of waffles-admin #582 (e751a2de). profiles_update RLS is:
--     FOR UPDATE USING (org_id = current_org_id() AND supabase_user_id = …)
--     WITH CHECK (same)
-- Both clauses constrain WHICH ROW may be written; neither constrains WHICH
-- COLUMNS. `authenticated` holds table- and column-level UPDATE on profiles in
-- production, and no trigger guarded the privilege columns.
--
-- So any authenticated member could issue, using the publishable key already in
-- their browser bundle:
--
--     PATCH /rest/v1/profiles?id=eq.<their own uuid>
--     {"role":"admin","is_developer":true,"admin_roles":["super_admin"]}
--
-- Admin helpers (current_is_org_admin / is_admin) are SECURITY DEFINER over a
-- LIVE row read, so every admin-gated policy flips on the next statement — no
-- token refresh needed.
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
-- not a protection.
--
-- The trigger cannot be granted around. It is the load-bearing control; the
-- REVOKEs below are kept as a cheap second layer that also produces a clearer
-- error for honest callers.

SET lock_timeout = '2s';
SET statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.prevent_privilege_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Only end-user sessions are constrained. Legitimate writers of these columns
  -- (admin member actions, imports, API admin routes) go through dbAdmin /
  -- service_role; migrations and maintenance run as postgres, where
  -- auth.role() is null.
  IF auth.role() IS DISTINCT FROM 'authenticated' AND auth.role() IS DISTINCT FROM 'anon' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- profiles_insert RLS constrains org_id/supabase_user_id (which row), not
    -- which privilege values that row starts with — an end-user session could
    -- otherwise self-insert already admin or active. Column defaults are the
    -- only values an end-user session may insert.
    IF NEW.role         IS DISTINCT FROM 'applicant'
       OR NEW.status       IS DISTINCT FROM 'registered'
       OR NEW.is_developer IS TRUE
       OR NEW.admin_roles  IS NULL
       OR COALESCE(array_length(NEW.admin_roles, 1), 0) > 0
    THEN
      RAISE EXCEPTION
        'role, admin_roles, is_developer and status are admin-managed and cannot be set by an end-user session'
        USING ERRCODE = '42501';  -- insufficient_privilege
    END IF;

    -- id has no column default (callers generate it client-side) and RLS
    -- doesn't constrain it, so a client could otherwise choose an arbitrary
    -- id — e.g. one already referenced by a dangling FK elsewhere. Ignore
    -- whatever the end-user session supplied and always generate server-side.
    NEW.id := gen_random_uuid();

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
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_privilege_self_escalation();

-- Second layer. Not sufficient alone (see above), but it costs nothing and
-- rejects the write earlier, with a column-specific message.
--
-- service_role deliberately keeps its grant: rolbypassrls skips RLS *policies*,
-- not column privileges, so revoking from it would break every admin write.
REVOKE UPDATE (role, admin_roles, is_developer, status, id) ON public.profiles FROM authenticated;
REVOKE UPDATE (role, admin_roles, is_developer, status, id) ON public.profiles FROM anon;
