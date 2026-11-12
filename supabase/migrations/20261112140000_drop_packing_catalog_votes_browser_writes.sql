SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.116: browser roles lose every write on packing_catalog_votes. Votes change only
-- through voteOnCatalogItem.
--
-- Why: a live integrity bypass
--   packing_catalog_votes (20260701120000) has packing_catalog_votes_insert_own and
--   packing_catalog_votes_update_own, both TO authenticated, and no SELECT or ALL policy.
--   authenticated holds INSERT and UPDATE. 20261112100000 kept them as its one
--   write-without-select exception and tracked the decision here.
--
--   Both paths work from a browser session and both skip the score:
--   - UPDATE. Postgres applies SELECT policies to an UPDATE only when it reads columns (WHERE or
--     RETURNING). An unfiltered `UPDATE packing_catalog_votes SET value = -1` passes update_own's
--     USING alone and flips every vote the caller owns.
--   - INSERT. insert_own lets the caller write its own vote row directly.
--   voteOnCatalogItem keeps packing_catalog_items.vote_score equal to the sum of the item's votes.
--   A vote written or flipped from the browser does not move vote_score, and the next
--   voteOnCatalogItem call applies its delta against a row the score never counted. The skew is
--   not bounded per voter: each cycle of a browser flip followed by a server vote moves the cached
--   score by 2 with no new row, so repeated cycles drift it without limit, and it persists.
--
-- Who writes votes
--   Only voteOnCatalogItem (packages/db/src/queries/packing-catalog.ts), through dbAdmin, which
--   bypasses RLS. Its callers are services/api/src/routes/public/packing.ts,
--   packages/mcp/src/tools/public-write.ts and src/app/(dashboard)/dashboard/packing/actions.ts. No
--   supabase-js .from('packing_catalog_votes'), dbRls query or browser upsert writes the table, so no
--   caller loses anything.
--
-- What it does
--   Guards, so it refuses an unexpected starting state:
--   - RLS is enabled.
--   - The policies are exactly insert_own (INSERT TO authenticated) and update_own (UPDATE TO
--     authenticated).
--   - authenticated holds exactly INSERT and UPDATE; anon holds nothing; no browser role holds a
--     column grant.
--   Then: DROP both policies; REVOKE INSERT, UPDATE FROM authenticated.
--   Post-conditions:
--   - RLS is still enabled and the table has no policy, so any browser write that ever regained a
--     grant would still match nothing.
--   - anon, authenticated and rls_client hold nothing on the table.
--   - service_role keeps SELECT, INSERT, UPDATE and DELETE (dbAdmin connects as postgres and is
--     unaffected).
--
-- Locks: DROP POLICY takes ACCESS EXCLUSIVE on packing_catalog_votes for the instant of each
-- catalog change; the table is small and written only by voteOnCatalogItem. lock_timeout bounds
-- any wait. REVOKE rewrites the pg_class row only.
--
-- Rollback (hand-run, not a migration):
--   CREATE POLICY packing_catalog_votes_insert_own ON public.packing_catalog_votes
--     FOR INSERT TO authenticated
--     WITH CHECK (supabase_user_id = public.current_supabase_user_id());
--   CREATE POLICY packing_catalog_votes_update_own ON public.packing_catalog_votes
--     FOR UPDATE TO authenticated
--     USING (supabase_user_id = public.current_supabase_user_id())
--     WITH CHECK (supabase_user_id = public.current_supabase_user_id());
--   GRANT INSERT, UPDATE ON public.packing_catalog_votes TO authenticated;

DO $$
DECLARE
  rel regclass := to_regclass('public.packing_catalog_votes');
  policy_shape text;
  role_name text;
BEGIN
  IF rel IS NULL THEN
    RAISE EXCEPTION 'public.packing_catalog_votes does not exist';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = rel) THEN
    RAISE EXCEPTION 'RLS is not enabled on public.packing_catalog_votes';
  END IF;

  SELECT string_agg(format('%s:%s:%s', polname, polcmd, polroles::regrole[]::text), ',' ORDER BY polname)
    INTO policy_shape
  FROM pg_policy WHERE polrelid = rel;
  IF policy_shape IS DISTINCT FROM
     'packing_catalog_votes_insert_own:a:{authenticated},packing_catalog_votes_update_own:w:{authenticated}' THEN
    RAISE EXCEPTION 'unexpected policies on public.packing_catalog_votes: %', policy_shape;
  END IF;

  IF NOT has_table_privilege('authenticated', rel, 'INSERT')
     OR NOT has_table_privilege('authenticated', rel, 'UPDATE')
     OR has_table_privilege('authenticated', rel, 'SELECT, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
    RAISE EXCEPTION 'authenticated does not hold exactly INSERT and UPDATE on public.packing_catalog_votes';
  END IF;
  IF has_table_privilege('anon', rel, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
    RAISE EXCEPTION 'anon holds a privilege on public.packing_catalog_votes';
  END IF;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'rls_client'] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_attribute a, aclexplode(a.attacl) x
      WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped
        AND x.grantee = role_name::regrole
    ) THEN
      RAISE EXCEPTION '% holds a column grant on public.packing_catalog_votes', role_name;
    END IF;
  END LOOP;
END
$$;

DROP POLICY packing_catalog_votes_insert_own ON public.packing_catalog_votes;
DROP POLICY packing_catalog_votes_update_own ON public.packing_catalog_votes;
REVOKE INSERT, UPDATE ON public.packing_catalog_votes FROM authenticated;

DO $$
DECLARE
  rel regclass := 'public.packing_catalog_votes'::regclass;
  role_name text;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = rel) THEN
    RAISE EXCEPTION 'RLS is not enabled on public.packing_catalog_votes after the drop';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = rel) THEN
    RAISE EXCEPTION 'public.packing_catalog_votes still has a policy after the drop';
  END IF;

  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'rls_client'] LOOP
    IF has_table_privilege(role_name, rel, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
      RAISE EXCEPTION '% holds a privilege on public.packing_catalog_votes', role_name;
    END IF;
    IF has_any_column_privilege(role_name, rel, 'SELECT, INSERT, UPDATE, REFERENCES') THEN
      RAISE EXCEPTION '% holds a column privilege on public.packing_catalog_votes', role_name;
    END IF;
  END LOOP;
  IF NOT has_table_privilege('service_role', rel, 'SELECT')
     OR NOT has_table_privilege('service_role', rel, 'INSERT')
     OR NOT has_table_privilege('service_role', rel, 'UPDATE')
     OR NOT has_table_privilege('service_role', rel, 'DELETE') THEN
    RAISE EXCEPTION 'service_role lost a privilege on public.packing_catalog_votes';
  END IF;
END
$$;
