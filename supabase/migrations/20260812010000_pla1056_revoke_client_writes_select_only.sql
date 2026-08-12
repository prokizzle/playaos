-- PLA-1056: Harden shift_signups / shelter_assignments / push_queue against client DML.
--
-- Parity of intent with waffles-admin #580 (743cb534), NOT a literal policy port.
--
-- Waffles fixed three PERMISSIVE write policies that OR-widened INSERT/UPDATE:
--   * shift_signups_no_anonymous
--   * shelter_assignments_payer_update  (WITH CHECK (true))
--   * "Authenticated users can insert push queue"
--
-- PlayaOS never kept those policies. After ADR-013 / PLA-475 these tables are
-- SELECT-only for `authenticated`; application writes go through dbAdmin
-- (service_role), which bypasses RLS. Recreating the waffles INSERT/UPDATE
-- policies here would re-open PostgREST write paths that PlayaOS closed on
-- purpose. PlayaOS also has no shelter_assignments.requested_payer_user_id, so
-- the payer UPDATE policy/trigger cannot be ported as written.
--
-- What remains is a grant footgun: anon/authenticated still hold INSERT /
-- UPDATE / DELETE / TRUNCATE. With no write policy, RLS already denies those
-- statements today — but a later migration that adds a careless PERMISSIVE
-- write policy would immediately make the existing grants exploitable. REVOKE
-- the write privileges so the grant layer matches the SELECT-only intent.
--
-- DROP POLICY IF EXISTS for the three waffles names is idempotent cleanup if a
-- remote ever inherited them; it is a no-op on a clean PlayaOS database.

SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- Idempotent cleanup of the waffles-era policy names (do not recreate).
DROP POLICY IF EXISTS "shift_signups_no_anonymous" ON public.shift_signups;
DROP POLICY IF EXISTS "shelter_assignments_payer_update" ON public.shelter_assignments;
DROP POLICY IF EXISTS "Authenticated users can insert push queue" ON public.push_queue;

-- Defense-in-depth: browser roles may SELECT (Realtime / PostgREST reads under
-- existing SELECT policies) but must not DML. service_role keeps its grants —
-- rolbypassrls skips policies, not privileges, and every production write path
-- for these tables uses dbAdmin.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.shift_signups FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.shift_signups FROM anon;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.shelter_assignments FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.shelter_assignments FROM anon;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.push_queue FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.push_queue FROM anon;
