set lock_timeout = '2s';
set statement_timeout = '30s';

-- PLA-926: drop legacy Clerk columns. Clerk was fully removed from runtime auth
-- (profiles.supabase_user_id + profiles_supabase_user_id_org_id_key superseded the
-- clerk link). No runtime code references these columns; they hold only stale
-- historical values.

-- The last DB objects referencing a clerk column are the five admin RLS policies on
-- account_merge_logs + dismissed_duplicates (defined in the base schema, never picked
-- up by the rls_policies_use_supabase_user_id sweep). They gate on
-- `p.clerk_user_id = auth.jwt() ->> 'sub'`, which is dead post-Clerk (clerk_user_id is
-- stale), so those policies currently match no one. Migrate them to the Supabase
-- pattern (org-scoped admin check via current_org_id() + current_supabase_user_id(),
-- matching every other table's policies) — this both unblocks the column drop and
-- restores the intended admin access.

drop policy if exists "Admins can read merge logs" on public.account_merge_logs;
create policy "Admins can read merge logs" on public.account_merge_logs
  for select to authenticated
  using (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = account_merge_logs.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

drop policy if exists "Admins can insert merge logs" on public.account_merge_logs;
create policy "Admins can insert merge logs" on public.account_merge_logs
  for insert to authenticated
  with check (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = account_merge_logs.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

drop policy if exists "Admins can read dismissed duplicates" on public.dismissed_duplicates;
create policy "Admins can read dismissed duplicates" on public.dismissed_duplicates
  for select to authenticated
  using (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = dismissed_duplicates.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

drop policy if exists "Admins can insert dismissed duplicates" on public.dismissed_duplicates;
create policy "Admins can insert dismissed duplicates" on public.dismissed_duplicates
  for insert to authenticated
  with check (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = dismissed_duplicates.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

drop policy if exists "Admins can delete dismissed duplicates" on public.dismissed_duplicates;
create policy "Admins can delete dismissed duplicates" on public.dismissed_duplicates
  for delete to authenticated
  using (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = dismissed_duplicates.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

-- With every policy migrated, the clerk columns have no remaining dependents.
-- Dropping each column also drops the index built on it
-- (profiles_clerk_user_id_org_id_key, organizations_clerk_org_id_key).

-- squawk-ignore ban-drop-column
alter table public.profiles drop column if exists clerk_user_id;

-- squawk-ignore ban-drop-column
alter table public.organizations drop column if exists clerk_org_id;

-- squawk-ignore ban-drop-column
alter table public.organizations drop column if exists owner_clerk_user_id;

-- squawk-ignore ban-drop-column
alter table public.org_configs drop column if exists clerk_metadata_hash;
