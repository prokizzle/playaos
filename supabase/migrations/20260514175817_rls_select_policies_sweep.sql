-- PLA-475 sub-PR 4: RLS SELECT policy sweep for remaining tenant-scoped tables.
--
-- For every `public.*` BASE TABLE that:
--   - has an `org_id` column typed `uuid NOT NULL`
--   - currently has zero RLS policies (i.e. not yet covered by PR #244/#245/#246
--     or earlier policies on api_keys/app_config/applications/dues_payments/
--     page_blocks/payments/profiles)
--
-- ...enable RLS and add a SELECT-only policy enforcing the org boundary via
-- `public.current_org_id()`. No INSERT/UPDATE/DELETE policies are added —
-- writes from the `authenticated` role are denied; production writes continue
-- to flow through `dbAdmin` (service_role) which bypasses RLS.
--
-- Why SELECT-only?
--   - Production traffic today routes writes through `dbAdmin`. Adding write
--     policies before any caller migrates to `dbRls` for writes would be
--     speculative and dangerous (a permissive write policy is harder to
--     un-ship than to add later).
--   - Supabase Realtime requires SELECT on subscribed tables for the
--     `authenticated` role; the same Clerk-JWT-via-publicMetadata-orgId
--     predicate that already works for `dues_payments` realtime applies here.
--
-- Excluded (need bespoke policies — handled separately):
--   - org_integrations    (nullable org_id — global integrations exist)
--   - waiver_templates    (nullable org_id — system templates exist)
--
-- Excluded (intentional deny-all defense-in-depth — must NOT get a policy):
--   - rate_limits         RLS-enabled with zero policies is the deliberate
--                         design (see `20260501200825_create_rate_limits.sql`).
--                         The `authenticated` + `anon` grants are also
--                         REVOKE'd, but the policy-less RLS is the second
--                         layer that catches accidental re-grants. Adding a
--                         policy here defeats that layer.
--
-- The DO block is idempotent: re-running is a no-op because
-- `DROP POLICY IF EXISTS` removes the prior version before recreating.
--
-- After this migration, ~80 tables gain SELECT RLS. Calling
-- `dbRls.rls(token, tx => tx.select().from(table)...)` will return only
-- same-org rows. Existing `dbAdmin` callers see no change.

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT t.table_name
    FROM information_schema.tables t
    JOIN information_schema.columns c
      ON t.table_schema = c.table_schema
     AND t.table_name = c.table_name
    WHERE t.table_schema = 'public'
      AND t.table_type = 'BASE TABLE'
      AND c.column_name = 'org_id'
      AND c.data_type = 'uuid'
      AND c.is_nullable = 'NO'
      -- Intentional deny-all (RLS on, no policies) — see header.
      AND t.table_name NOT IN ('rate_limits')
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public'
          AND p.tablename = t.table_name
      )
    ORDER BY t.table_name
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.table_name);
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON public.%I',
      r.table_name || '_select_org',
      r.table_name
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (org_id = public.current_org_id())',
      r.table_name || '_select_org',
      r.table_name
    );
  END LOOP;
END
$$;
