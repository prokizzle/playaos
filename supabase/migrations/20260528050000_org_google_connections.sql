-- Org-level Google camp-calendar connection (PLA-663 / google-calendar-dual-auth).
-- One connection per org, independent of any single admin. Holds OAuth tokens + the
-- chosen camp calendar. Mirrors the plaintext-token + admin-only-RLS precedent of
-- outbound_webhook_endpoints (ADR-025). Authored but not yet applied; apply with
-- `supabase db push`.

create table public.org_google_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  token_expires_at timestamptz not null,
  granted_scopes text[] not null default '{}',
  connected_by_user_id uuid,
  calendar_id text,
  calendar_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint org_google_connections_org_id_key unique (org_id)
);

create index org_google_connections_org_id_idx
  on public.org_google_connections using btree (org_id);

alter table public.org_google_connections enable row level security;

-- Auto-maintain updated_at (moddatetime extension enabled in 20260508021458).
create trigger handle_updated_at before update on public.org_google_connections
  for each row execute function moddatetime('updated_at');

-- Admins/super_admins only, for both reads and writes. The access/refresh tokens are
-- secrets; Postgres RLS is row-level (no column masking), so exposing a row exposes the
-- tokens — hence NO broad org-member SELECT policy. Platform writes go through dbAdmin
-- (server actions / OAuth callback), which bypasses RLS; this policy is the defense for
-- any future dbRls reader. Scope matches ADR-013 / ADR-024 / ADR-025.
create policy "org_google_connections_all_admin" on public.org_google_connections
  for all to authenticated
  using (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = org_google_connections.org_id
        and p.role in ('admin', 'super_admin')
    )
  )
  with check (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = org_google_connections.org_id
        and p.role in ('admin', 'super_admin')
    )
  );
