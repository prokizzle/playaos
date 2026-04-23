-- Account management support: duplicate dismissal, merge audit logs, and
-- auth metadata helpers for account cleanup flows.

create table if not exists public.account_merge_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  primary_profile_id uuid not null references public.profiles(id),
  merged_profile_email text not null,
  merged_auth_provider text,
  merged_by uuid references public.profiles(id) on delete set null,
  merged_at timestamptz not null default now(),
  details jsonb
);

create index if not exists idx_account_merge_logs_primary_profile
  on public.account_merge_logs(primary_profile_id);

alter table public.account_merge_logs enable row level security;

drop policy if exists "Admins can read merge logs" on public.account_merge_logs;
create policy "Admins can read merge logs"
  on public.account_merge_logs
  for select
  using (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    and exists (
      select 1
      from public.profiles p
      where p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        and p.org_id = account_merge_logs.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

drop policy if exists "Admins can insert merge logs" on public.account_merge_logs;
create policy "Admins can insert merge logs"
  on public.account_merge_logs
  for insert
  with check (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    and exists (
      select 1
      from public.profiles p
      where p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        and p.org_id = account_merge_logs.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

create table if not exists public.dismissed_duplicates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  profile_id_a uuid not null,
  profile_id_b uuid not null,
  dismissed_by uuid references public.profiles(id) on delete set null,
  dismissed_at timestamptz not null default now()
);

create unique index if not exists dismissed_duplicates_pair_unique
  on public.dismissed_duplicates (least(profile_id_a, profile_id_b), greatest(profile_id_a, profile_id_b));

alter table public.dismissed_duplicates enable row level security;

drop policy if exists "Admins can read dismissed duplicates" on public.dismissed_duplicates;
create policy "Admins can read dismissed duplicates"
  on public.dismissed_duplicates
  for select
  using (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    and exists (
      select 1
      from public.profiles p
      where p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        and p.org_id = dismissed_duplicates.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

drop policy if exists "Admins can insert dismissed duplicates" on public.dismissed_duplicates;
create policy "Admins can insert dismissed duplicates"
  on public.dismissed_duplicates
  for insert
  with check (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    and exists (
      select 1
      from public.profiles p
      where p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        and p.org_id = dismissed_duplicates.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

drop policy if exists "Admins can delete dismissed duplicates" on public.dismissed_duplicates;
create policy "Admins can delete dismissed duplicates"
  on public.dismissed_duplicates
  for delete
  using (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    and exists (
      select 1
      from public.profiles p
      where p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        and p.org_id = dismissed_duplicates.org_id
        and p.role = any (array['admin'::text, 'super_admin'::text])
    )
  );

create or replace function public.get_auth_metadata(user_ids uuid[])
returns table(user_id uuid, provider text, last_sign_in_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  select
    u.id as user_id,
    coalesce(i.provider, 'unknown') as provider,
    u.last_sign_in_at
  from auth.users u
  left join lateral (
    select provider
    from auth.identities
    where user_id = u.id
    order by created_at
    limit 1
  ) i on true
  where u.id = any(user_ids);
$$;

revoke all on function public.get_auth_metadata(uuid[]) from public;
grant all on function public.get_auth_metadata(uuid[]) to service_role;

create or replace function public.transfer_auth_identities(source_user_id uuid, target_user_id uuid)
returns int4
language plpgsql
security definer
set search_path = ''
as $$
declare
  transferred_count int4;
begin
  if source_user_id = target_user_id then
    return 0;
  end if;

  update auth.identities
  set user_id = target_user_id
  where user_id = source_user_id
    and not exists (
      select 1
      from auth.identities existing
      where existing.user_id = target_user_id
        and existing.provider = auth.identities.provider
    );

  get diagnostics transferred_count = row_count;
  return transferred_count;
end;
$$;

revoke all on function public.transfer_auth_identities(uuid, uuid) from public;
grant all on function public.transfer_auth_identities(uuid, uuid) to service_role;
