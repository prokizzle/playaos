-- Fix three RLS policies that grant more than intended.
--
-- Postgres OR-combines PERMISSIVE policies for the same command. A permissive
-- policy whose WITH CHECK does not constrain the row therefore does not narrow
-- anything — it widens, and subsumes every sibling policy on that command.
-- All three policies below were written permissive where the intent was to
-- restrict, or left WITH CHECK unconstrained.
--
-- `authenticated` holds full DML on these tables in production, so RLS is the
-- only layer standing behind them.

-- ---------------------------------------------------------------------------
-- 1. shift_signups — anonymous guard inverted
-- ---------------------------------------------------------------------------
-- 00028 added this with the comment "prevent anonymous users from signing up
-- for shifts". As a PERMISSIVE policy it does the opposite: the effective INSERT
-- check became
--     (is_admin()) OR (user_id = auth.uid()) OR (NOT is_anonymous)
-- and the third disjunct is satisfied by every ordinary signed-in user while
-- constraining nothing — so any authenticated member could insert a signup row
-- naming any other member, and shift_signups_own was dead code.
--
-- RESTRICTIVE is what "prevent" requires: it ANDs, giving
--     (is_admin() OR user_id = auth.uid()) AND (NOT is_anonymous)
DROP POLICY IF EXISTS "shift_signups_no_anonymous" ON public.shift_signups;

CREATE POLICY "shift_signups_no_anonymous" ON public.shift_signups
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (NOT COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false));

-- Preserved by this change:
--   * member self-signup  (api/member/shifts inserts user_id = own id)  -> shift_signups_own
--   * admin assigning others (admin/shifts/actions.ts, RLS client)      -> shift_signups_admin
--     (FOR ALL with USING and no WITH CHECK; Postgres reuses USING as the
--      INSERT check, so admins keep insert rights.)

-- ---------------------------------------------------------------------------
-- 2. shelter_assignments — payer could rewrite the row arbitrarily
-- ---------------------------------------------------------------------------
-- USING correctly limited *which* rows a requested payer may target, but
-- WITH CHECK (true) placed no limit on *what they may write there*: is_owner
-- could be set true, status forced to any value, shelter_id repointed.
--
-- The only legitimate transition is resolvePendingPayerRequests() approving a
-- request into a shelter the payer controls:
--     { shelter_id, requested_payer_user_id: null, status: 'confirmed' }
-- Declining deletes the row instead and is covered by shelter_assignments_payer_delete.
DROP POLICY IF EXISTS "shelter_assignments_payer_update" ON public.shelter_assignments;

CREATE POLICY "shelter_assignments_payer_update" ON public.shelter_assignments
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = requested_payer_user_id AND status = 'pending')
  WITH CHECK (
    is_owner = false
    AND status = 'confirmed'
    AND requested_payer_user_id IS NULL
    -- Only into a shelter this caller actually controls. rv_dues_payer_user_id
    -- is included because an RV's dues payer need not be its owner.
    AND EXISTS (
      SELECT 1 FROM shelters s
      WHERE s.id = shelter_id
        AND (s.owner_user_id = auth.uid() OR s.rv_dues_payer_user_id = auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- 3. push_queue — any authenticated user could enqueue for any user
-- ---------------------------------------------------------------------------
-- 00176's WITH CHECK only asserted the caller's *role*, never the target row,
-- so user_id / title / body were unconstrained. Exploitability is limited today
-- because token is NOT NULL and device_tokens SELECT is scoped to the owner, so
-- a caller cannot obtain another member's token — but nothing about the policy
-- enforces that, and it should not be load-bearing.
--
-- Narrowed to self-targeted rows. Every server-side enqueue path uses the
-- service client, which is unaffected (see "Service role can manage push queue").
DROP POLICY IF EXISTS "Authenticated users can insert push queue" ON public.push_queue;

CREATE POLICY "push_queue_insert_own" ON public.push_queue
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 4. shelter_assignments — the payer must not be able to redirect the request
-- ---------------------------------------------------------------------------
-- The tightened policy above still leaves user_id unconstrained: USING pins
-- which row the payer may grab, but nothing stops them rewriting user_id in the
-- same statement, approving a request addressed to them on behalf of a
-- different member. WITH CHECK cannot express "user_id is unchanged" because it
-- cannot reference OLD, so this needs a trigger — the same instrument used for
-- the profiles privilege columns.
--
-- resolvePendingPayerRequests() only ever writes shelter_id,
-- requested_payer_user_id and status, so pinning user_id costs the real flow
-- nothing.

CREATE OR REPLACE FUNCTION public.prevent_shelter_assignment_reassignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  -- Admin paths run through createServiceClient(); migrations run as postgres.
  IF auth.role() IS DISTINCT FROM 'authenticated' AND auth.role() IS DISTINCT FROM 'anon' THEN
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'shelter_assignments.user_id cannot be reassigned by an end-user session'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS shelter_assignments_prevent_reassignment ON public.shelter_assignments;

CREATE TRIGGER shelter_assignments_prevent_reassignment
  BEFORE UPDATE ON public.shelter_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_shelter_assignment_reassignment();
