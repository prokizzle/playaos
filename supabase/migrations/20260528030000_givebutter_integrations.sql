-- Givebutter direct integration: per-org credentials (PLA-655 / PLA-487 Slice 1).
-- Today Givebutter uses a single global GIVEBUTTER_WEBHOOK_SECRET env var and the
-- default org (getDefaultOrgId). This moves it to per-org API key + inbound webhook
-- secret (the value Givebutter echoes in the `signature` header), so external camps
-- can each connect their own Givebutter account.
-- Authored but not yet applied; apply with `supabase db push`.

create table public.givebutter_integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  api_key text not null,
  webhook_secret text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One Givebutter connection per org. The unique constraint's btree index also
  -- serves org_id prefix lookups, so no separate org_id index is needed.
  constraint givebutter_integrations_org_id_key unique (org_id)
);

alter table public.givebutter_integrations enable row level security;

-- Auto-maintain updated_at (moddatetime extension enabled in 20260508021458).
create trigger handle_updated_at before update on public.givebutter_integrations
  for each row execute function moddatetime(updated_at);

-- Admins/super_admins only, for both reads and writes. The `api_key` and
-- `webhook_secret` columns are sensitive; since Postgres RLS is row-level (no
-- column masking), exposing a row would leak the credentials — so there is
-- deliberately no broad org-member SELECT policy. The webhook receiver and any
-- system job read this row via the service role / dbAdmin (which bypasses RLS),
-- not through this policy. Mirrors ADR-025 (outbound_webhook_endpoints) and the
-- ADR-013 / ADR-024 RLS shape.
create policy "givebutter_integrations_write_admin" on public.givebutter_integrations
  for all to authenticated
  using (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = givebutter_integrations.org_id
        and p.role in ('admin', 'super_admin')
    )
  )
  with check (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = givebutter_integrations.org_id
        and p.role in ('admin', 'super_admin')
    )
  );
