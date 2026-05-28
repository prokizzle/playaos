-- Outbound webhook infrastructure (PLA-650 / PLA-484 Slice 1).
-- Generic, multi-event outbound webhooks. First event (Slice 2): application.status_changed.
-- Authored but not yet applied; apply with `supabase db push`.

create table public.outbound_webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  url text not null,
  secret text not null,
  event_filters text[] not null default '{}',
  is_active boolean not null default true,
  consecutive_failures integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_delivery_at timestamptz,
  last_failure_at timestamptz,
  constraint outbound_webhook_endpoints_url_https_check check (url like 'https://%'),
  constraint outbound_webhook_endpoints_failures_nonneg_check check (consecutive_failures >= 0)
);

create index outbound_webhook_endpoints_org_id_idx
  on public.outbound_webhook_endpoints using btree (org_id);

create table public.outbound_webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  endpoint_id uuid not null references public.outbound_webhook_endpoints(id) on delete cascade,
  event_id text not null,
  event_type text not null,
  status text not null default 'pending',
  attempts integer not null default 0,
  last_error text,
  payload_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  delivered_at timestamptz,
  constraint outbound_webhook_deliveries_status_check
    check (status = any (array['pending'::text, 'delivered'::text, 'failed'::text, 'circuit_broken'::text])),
  constraint outbound_webhook_deliveries_attempts_nonneg_check check (attempts >= 0),
  constraint outbound_webhook_deliveries_endpoint_event_key unique (endpoint_id, event_id)
);

-- The unique (endpoint_id, event_id) constraint's btree index also serves
-- endpoint_id prefix lookups, so no separate endpoint_id index is needed.
create index outbound_webhook_deliveries_org_id_idx
  on public.outbound_webhook_deliveries using btree (org_id);

alter table public.outbound_webhook_endpoints enable row level security;
alter table public.outbound_webhook_deliveries enable row level security;

-- Auto-maintain updated_at (moddatetime extension enabled in 20260508021458).
create trigger handle_updated_at before update on public.outbound_webhook_endpoints
  for each row execute function moddatetime('updated_at');
create trigger handle_updated_at before update on public.outbound_webhook_deliveries
  for each row execute function moddatetime('updated_at');

-- Endpoints: admins/super_admins only, for both reads and writes. The `secret`
-- column is the HMAC signing key; since Postgres RLS is row-level (no column
-- masking), exposing a row exposes the secret — so there is deliberately no
-- broad org-member SELECT policy. The `for all` policy below covers admin reads.
create policy "outbound_webhook_endpoints_write_admin" on public.outbound_webhook_endpoints
  for all to authenticated
  using (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = outbound_webhook_endpoints.org_id
        and p.role in ('admin', 'super_admin')
    )
  )
  with check (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = outbound_webhook_endpoints.org_id
        and p.role in ('admin', 'super_admin')
    )
  );

-- Deliveries: admins read for audit. Writes are system-only (the delivery worker
-- uses the service role / dbAdmin, which bypasses RLS), so no write policy here.
create policy "outbound_webhook_deliveries_read_admin" on public.outbound_webhook_deliveries
  for select to authenticated
  using (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = outbound_webhook_deliveries.org_id
        and p.role in ('admin', 'super_admin')
    )
  );
