-- Make is_test_account admin-managed before anything starts reading it.
--
-- Today is_test_account is inert: exactly one view filters on it
-- (member_current_year, 00187:31) and that view has no production readers, so a
-- member who sets the flag on themselves changes nothing they would notice.
--
-- The migrations that follow this one make the flag load-bearing. Once every
-- headcount, dues total, export, liability alert and reminder cohort excludes
-- flagged profiles, the flag becomes a switch labelled "remove me from all camp
-- planning" — and it is currently member-writable:
--
--     PATCH /rest/v1/profiles?id=eq.<their own uuid>
--     {"is_test_account": true}
--
-- profiles_update_own (00028:31) constrains WHICH ROW, never WHICH COLUMNS, and
-- 00296 established that `authenticated` holds column-level UPDATE on profiles
-- in production. 00296 guarded role, admin_roles, is_developer, status and id —
-- is_test_account was not privilege-bearing at the time and was left out.
--
-- It is privilege-bearing now, in the other direction: not "give me access" but
-- "stop counting me". A member who wanted out of the shift-gap nag list, the
-- dues chase or the liability-waiver alert could take themselves out of the
-- kitchen's headcount at the same time, and nothing would surface it. At BRC
-- there is no resupply.
--
-- Same two-layer shape as 00296, for the same reasons documented there: the
-- trigger is load-bearing (a later table-level GRANT silently undoes a
-- column-level REVOKE), the REVOKE is a cheap second layer with a clearer error.
--
-- INSERT is a separate path: there is no OLD row to compare, so the UPDATE
-- trigger cannot see values set at creation time. profiles_insert_self
-- (00028:39) allows authenticated INSERT with only id = auth.uid(), and 00296
-- only revoked UPDATE on the privilege columns — so an end-user INSERT could
-- still set role/admin_roles/is_developer/status/is_test_account. The BEFORE
-- INSERT trigger forces those columns to their table defaults (the same values
-- handle_new_user relies on). Auth's handle_new_user is SECURITY DEFINER and
-- inserts only non-privilege columns; admin/seed writers use the service role.

CREATE OR REPLACE FUNCTION public.prevent_privilege_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  -- Only end-user sessions are constrained. Every legitimate writer of these
  -- columns (admin/members/actions.ts, members/import-actions.ts,
  -- api/admin/members/*, scripts/seed-apple-reviewers.ts) goes through
  -- createServiceClient(); migrations and maintenance run as postgres, where
  -- auth.role() is null.
  IF auth.role() IS DISTINCT FROM 'authenticated' AND auth.role() IS DISTINCT FROM 'anon' THEN
    RETURN NEW;
  END IF;

  -- INSERT: no OLD row. Allow only table defaults for admin-managed columns —
  -- the values handle_new_user already relies on when it omits them.
  IF TG_OP = 'INSERT' THEN
    IF NEW.role            IS DISTINCT FROM 'applicant'
       OR NEW.admin_roles     IS DISTINCT FROM '{}'::text[]
       OR NEW.is_developer    IS DISTINCT FROM false
       OR NEW.status          IS DISTINCT FROM 'registered'
       OR NEW.is_test_account IS DISTINCT FROM false
    THEN
      RAISE EXCEPTION
        'role, admin_roles, is_developer, status and is_test_account are admin-managed and cannot be set by an end-user session'
        USING ERRCODE = '42501';  -- insufficient_privilege
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.role            IS DISTINCT FROM OLD.role
     OR NEW.admin_roles     IS DISTINCT FROM OLD.admin_roles
     OR NEW.is_developer    IS DISTINCT FROM OLD.is_developer
     OR NEW.status          IS DISTINCT FROM OLD.status
     OR NEW.id              IS DISTINCT FROM OLD.id
     OR NEW.is_test_account IS DISTINCT FROM OLD.is_test_account
  THEN
    RAISE EXCEPTION
      'role, admin_roles, is_developer, status, id and is_test_account are admin-managed and cannot be set by an end-user session'
      USING ERRCODE = '42501';  -- insufficient_privilege
  END IF;

  RETURN NEW;
END;
$$;

-- 00296 created the UPDATE trigger; replacing the function body covers UPDATE.
-- INSERT needs its own trigger — same function, different event.
DROP TRIGGER IF EXISTS profiles_prevent_privilege_self_escalation_insert ON public.profiles;

CREATE TRIGGER profiles_prevent_privilege_self_escalation_insert
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_privilege_self_escalation();

-- Second layer. service_role deliberately keeps its grant: rolbypassrls skips
-- RLS *policies*, not column privileges, so revoking from it would break every
-- admin write path.
REVOKE UPDATE (is_test_account) ON public.profiles FROM authenticated;
REVOKE UPDATE (is_test_account) ON public.profiles FROM anon;

-- 00296 revoked UPDATE on these; close the INSERT path the same way.
-- Leave INSERT (id) granted: profiles_insert_self (00028:39) is an intentional
-- edge-case path that must supply the non-defaulted PK as auth.uid(). Revoking
-- UPDATE (id) still blocks changing it after insert. Explicit GRANT covers
-- preview DBs that already applied an earlier draft of this migration which
-- revoked INSERT (id).
REVOKE INSERT (role, admin_roles, is_developer, status, is_test_account)
  ON public.profiles FROM authenticated;
REVOKE INSERT (role, admin_roles, is_developer, status, is_test_account)
  ON public.profiles FROM anon;
GRANT INSERT (id) ON public.profiles TO authenticated;
GRANT INSERT (id) ON public.profiles TO anon;
