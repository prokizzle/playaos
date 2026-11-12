SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.114 write-policy pass: the 32 public tables that have a policy for INSERT,
-- UPDATE, DELETE or ALL are pinned to exactly the browser-role privileges their policies back.
-- Tier A (20261112060000), Tier B (20261112080000) and Tier C (20261112090000) covered the 147
-- tables without a write policy.
--
-- The rule
--   For anon and authenticated, a privilege stays only if a policy for that command (or ALL) names
--   the role (or public). Everything else is revoked; nothing is granted. Each row states the
--   target as letters (S, I, U, D) per role. rls_client holds no direct grant and inherits both
--   roles (20260513220700), so its target is their union. service_role, postgres and
--   supabase_auth_admin (profiles_select_auth_hook) are unchanged.
--
-- Prod, checked read-only on 2026-11-12
--   32 tables, 81 policies, RLS on for all. No direct rls_client or PUBLIC grant.
--   Already at target (5 rows, assertion only):
--   - listing_images: anon S, authenticated S/I/U/D.
--   - listing_flags, listing_replies: authenticated S/I, anon nothing.
--   - event_migration_mappings: nothing for either role.
--   - listings: authenticated I/U/D, anon nothing at table level, and column SELECT for both.
--   Changed (27 rows): both roles hold full S/I/U/D today. anon keeps only what a public policy
--   backs (SELECT on packing_catalog_items); authenticated keeps what its policies back.
--
-- listings: column reads only
--   20260731200000_pla1000_listings_table_grants.sql revoked ALL and granted SELECT on 14 columns
--   to anon and authenticated, withholding reply_email: with the anon key anyone could otherwise
--   harvest the sellers' contact emails (20260627151621_marketplace_listings_schema.sql). In prod
--   these are the only column grants on any of the 32 tables. A table-level REVOKE SELECT also
--   revokes every column privilege, so for this row the migration never revokes SELECT; it asserts
--   that table-level SELECT is absent and that anon, authenticated and rls_client can SELECT
--   exactly those 14 columns. Any other row with a browser-role column grant makes it fail.
--
-- Exceptions, named in the DO block
--   - packing_catalog_votes keeps authenticated INSERT and UPDATE, which its policies back, but it
--     has no SELECT policy. A browser UPDATE or upsert with a WHERE clause therefore matches no
--     rows; the missing SELECT policy is tracked as a policy fix. It is the only row allowed to
--     keep a write without a SELECT or ALL policy for that role.
--   - event_migration_mappings has one policy, event_migration_mappings_deny_browser, FOR ALL to
--     anon and authenticated with USING and WITH CHECK ending in "AND false". It backs nothing,
--     so the target is no privilege; the guard accepts only that deny shape on this table.
--
-- Grants the policies themselves rely on
--   Most admin policies evaluate EXISTS (SELECT FROM profiles ...) as the caller, so authenticated
--   keeps SELECT on profiles. listing_images_select (public) and listing_replies_select read
--   listings, which anon and authenticated keep reading through the column grants (listings.id,
--   user_id, status and scope are among them). packing_item_placements_write_own reads containers,
--   where authenticated keeps SELECT. The migration checks these after the loop.
--
-- Who uses the browser-role privileges
--   dbRls (rls_client): getApplicationByIdRls (applications SELECT), getPaymentByIdRls and
--   listPaymentsRls (payments SELECT), getProfileByIdRls (profiles SELECT); createListing,
--   createCampListing and createShelterShareListing (listings INSERT, two with RETURNING),
--   listCampListings (listings SELECT), addListingImage and createListingReply (INSERT ...
--   RETURNING), flagListing (listing_flags INSERT ... ON CONFLICT DO NOTHING).
--   apps/wafflecamp-mobile reads profiles and updates it (push token in lib/push-notifications.ts,
--   profile edit with .select() in lib/queries/profiles.ts), backed by profiles_update and
--   profiles_select. No live app calls supabase-js .from() on these tables; apps/wafflecamp does,
--   but its prod Vercel project has no SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL.
--   Every other privilege kept here is backed by a policy but has no browser caller today; dbAdmin
--   performs those operations.
--   Realtime publishes applications and dues_payments from this set; authenticated keeps SELECT
--   on both, so delivery is unchanged.
--
-- Locks: as measured for 20261112030000, GRANT and REVOKE rewrite each table's pg_class row and
-- take no lock on the table; only an uncommitted DDL on the same table makes them wait, bounded by
-- lock_timeout.
--
-- Rollback (hand-run, not a migration; restores the 27 changed rows only):
--   GRANT SELECT, INSERT, UPDATE, DELETE ON <each changed table> TO anon, authenticated;

DO $$
DECLARE
  -- Keeps a write without a SELECT policy; its UPDATE path is dead until one is added.
  write_without_select constant text[] := ARRAY['packing_catalog_votes'];
  -- Has only a policy that can never pass.
  deny_only constant text[] := ARRAY['event_migration_mappings'];
  r record;
  rel regclass;
  role_name text;
  letter text;
  command text;
  kept text;
  readable text[];
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- Already at target in prod (assertion only).
      ('event_migration_mappings', '', '', NULL::text[]),
      ('listing_flags', '', 'SI', NULL::text[]),
      ('listing_images', 'S', 'SIUD', NULL::text[]),
      ('listing_replies', '', 'SI', NULL::text[]),
      ('listings', '', 'IUD', ARRAY['id', 'user_id', 'category', 'subcategory', 'title', 'body', 'price', 'location', 'status', 'created_at', 'updated_at', 'search_vector', 'scope', 'org_id']),
      -- Full S/I/U/D for both roles in prod. anon loses everything its policies do not back; authenticated keeps what they back.
      ('account_merge_logs', '', 'SI', NULL::text[]),
      ('api_keys', '', 'SIU', NULL::text[]),
      ('app_config', '', 'SIU', NULL::text[]),
      ('applications', '', 'SIUD', NULL::text[]),
      ('containers', '', 'SIUD', NULL::text[]),
      ('dismissed_duplicates', '', 'SID', NULL::text[]),
      ('dues_collections', '', 'SIUD', NULL::text[]),
      ('dues_payments', '', 'SIUD', NULL::text[]),
      ('givebutter_integrations', '', 'SIUD', NULL::text[]),
      ('kitchen_briefing_settings', '', 'SIU', NULL::text[]),
      ('org_google_connections', '', 'SIUD', NULL::text[]),
      ('outbound_webhook_endpoints', '', 'SIUD', NULL::text[]),
      ('packing_catalog_items', 'S', 'SI', NULL::text[]),
      ('packing_catalog_votes', '', 'IU', NULL::text[]),
      ('packing_item_placements', '', 'SIUD', NULL::text[]),
      ('packing_item_status', '', 'SIUD', NULL::text[]),
      ('packing_template_hides_org', '', 'SIUD', NULL::text[]),
      ('packing_template_hides_user', '', 'SIUD', NULL::text[]),
      ('packing_template_source_joins_user', '', 'SIUD', NULL::text[]),
      ('payments', '', 'SIUD', NULL::text[]),
      ('personal_items', '', 'SIUD', NULL::text[]),
      ('profiles', '', 'SIUD', NULL::text[]),
      ('public_api_keys', '', 'SIU', NULL::text[]),
      ('reminder_settings', '', 'SIU', NULL::text[]),
      ('shopping_items', '', 'SIUD', NULL::text[]),
      ('summer_camp_events', '', 'SIUD', NULL::text[]),
      ('summer_camp_rsvps', '', 'SIUD', NULL::text[])
    ) AS t(table_name, anon_privs, auth_privs, select_columns)
  LOOP
    rel := to_regclass(format('public.%I', r.table_name));
    IF rel IS NULL THEN
      RAISE EXCEPTION 'write-policy table public.% does not exist', r.table_name;
    END IF;

    -- A column ACL is invisible to has_table_privilege, and a table-level REVOKE SELECT would
    -- strip it. Only rows that declare select_columns may carry one for a browser role. The
    -- migration is one transaction, so raising here undoes every earlier row as well.
    IF r.select_columns IS NULL AND EXISTS (
      SELECT 1
      FROM pg_attribute a
      CROSS JOIN LATERAL aclexplode(a.attacl) AS acl
      JOIN pg_roles g ON g.oid = acl.grantee
      WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
        AND g.rolname IN ('anon', 'authenticated', 'rls_client')
    ) THEN
      RAISE EXCEPTION 'public.% has a column grant to a browser role but declares no select_columns',
        r.table_name;
    END IF;

    IF r.table_name = ANY (deny_only) THEN
      IF EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = r.table_name
          AND NOT (p.cmd = 'ALL' AND p.qual LIKE '%AND false)' AND p.with_check LIKE '%AND false)')
      ) OR r.anon_privs <> '' OR r.auth_privs <> '' THEN
        RAISE EXCEPTION 'public.% is listed as deny-only but has a policy that can pass', r.table_name;
      END IF;
    ELSE
      FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        kept := CASE role_name WHEN 'anon' THEN r.anon_privs ELSE r.auth_privs END;
        FOREACH letter IN ARRAY ARRAY['S', 'I', 'U', 'D'] LOOP
          command := CASE letter WHEN 'S' THEN 'SELECT' WHEN 'I' THEN 'INSERT' WHEN 'U' THEN 'UPDATE' ELSE 'DELETE' END;
          -- A column-level read counts as a kept SELECT for the policy check.
          IF position(letter IN kept) > 0 OR (letter = 'S' AND r.select_columns IS NOT NULL) THEN
            IF NOT EXISTS (
              SELECT 1 FROM pg_policies p
              WHERE p.schemaname = 'public' AND p.tablename = r.table_name
                AND p.cmd IN (command, 'ALL') AND p.roles && ARRAY[role_name, 'public']::name[]
            ) THEN
              RAISE EXCEPTION 'public.% keeps % for % but no policy backs it', r.table_name, command, role_name;
            END IF;
          ELSIF EXISTS (
            SELECT 1 FROM pg_policies p
            WHERE p.schemaname = 'public' AND p.tablename = r.table_name
              AND p.cmd IN (command, 'ALL') AND p.roles && ARRAY[role_name, 'public']::name[]
          ) THEN
            RAISE EXCEPTION 'public.% revokes % from % but a policy backs it', r.table_name, command, role_name;
          END IF;
        END LOOP;

        -- A kept write needs a SELECT path: UPDATE/DELETE with WHERE, upsert and RETURNING read rows.
        IF kept ~ '[IUD]' AND NOT (r.table_name = ANY (write_without_select)) AND NOT EXISTS (
          SELECT 1 FROM pg_policies p
          WHERE p.schemaname = 'public' AND p.tablename = r.table_name
            AND p.cmd IN ('SELECT', 'ALL') AND p.roles && ARRAY[role_name, 'public']::name[]
        ) THEN
          RAISE EXCEPTION 'public.% keeps a write for % without a SELECT or ALL policy', r.table_name, role_name;
        END IF;
      END LOOP;
    END IF;

    -- Reach the target by revoking only. A table-level REVOKE SELECT would also strip column
    -- grants, so it is never issued for a row with select_columns.
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      kept := CASE role_name WHEN 'anon' THEN r.anon_privs ELSE r.auth_privs END;
      FOREACH letter IN ARRAY ARRAY['S', 'I', 'U', 'D'] LOOP
        CONTINUE WHEN position(letter IN kept) > 0;
        CONTINUE WHEN letter = 'S' AND r.select_columns IS NOT NULL;
        command := CASE letter WHEN 'S' THEN 'SELECT' WHEN 'I' THEN 'INSERT' WHEN 'U' THEN 'UPDATE' ELSE 'DELETE' END;
        EXECUTE format('REVOKE %s ON public.%I FROM %I', command, r.table_name, role_name);
      END LOOP;
    END LOOP;

    -- Post-condition: the exact target for anon, authenticated and rls_client.
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'rls_client'] LOOP
      kept := CASE role_name
        WHEN 'anon' THEN r.anon_privs
        WHEN 'authenticated' THEN r.auth_privs
        ELSE r.anon_privs || r.auth_privs
      END;
      FOREACH letter IN ARRAY ARRAY['S', 'I', 'U', 'D'] LOOP
        command := CASE letter WHEN 'S' THEN 'SELECT' WHEN 'I' THEN 'INSERT' WHEN 'U' THEN 'UPDATE' ELSE 'DELETE' END;
        IF has_table_privilege(role_name, rel, command) IS DISTINCT FROM (position(letter IN kept) > 0) THEN
          RAISE EXCEPTION '% % on public.% is not %', role_name, command, r.table_name, position(letter IN kept) > 0;
        END IF;
      END LOOP;
      IF r.select_columns IS NOT NULL THEN
        SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname::text COLLATE "C"), ARRAY[]::text[])
        INTO readable
        FROM pg_attribute a
        WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped
          AND has_column_privilege(role_name, rel, a.attnum, 'SELECT');
        IF readable IS DISTINCT FROM (SELECT array_agg(c ORDER BY c COLLATE "C") FROM unnest(r.select_columns) AS c) THEN
          RAISE EXCEPTION 'column SELECT for % on public.% is %, expected %',
            role_name, r.table_name, readable, r.select_columns;
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  -- The SELECT the policies above evaluate as the caller.
  IF NOT has_table_privilege('authenticated', 'public.profiles', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.containers', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated lost the SELECT on profiles or containers that its policies read';
  END IF;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF NOT has_column_privilege(role_name, 'public.listings', 'id', 'SELECT')
       OR NOT has_column_privilege(role_name, 'public.listings', 'user_id', 'SELECT')
       OR NOT has_column_privilege(role_name, 'public.listings', 'status', 'SELECT') THEN
      RAISE EXCEPTION '% lost the listings columns that the listing_* policies read', role_name;
    END IF;
  END LOOP;
END
$$;
