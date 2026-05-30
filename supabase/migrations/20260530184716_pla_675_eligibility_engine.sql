-- PLA-675 (slice 1 of PLA-674): tier-eligibility engine schema.
--
-- Adds the per-org primitives needed to drive admin-configurable tier
-- eligibility:
--   * fee_tiers.eligibility_rules — flat AND-list of rules per tier
--   * commitments / member_commitments — admin-defined attributes members fill in
--   * add_ons / member_add_ons — purchasable line items (webhook + admin attest)
--
-- No behavior change shipped in this slice. eligibility_rules defaults to '[]'
-- so existing camps keep behaving exactly as they do today. Admin UI / member
-- UI / Givebutter wiring land in slices 2-4.
--
-- Tenant-scoping mirrors fee_tiers / pricing_windows (RLS by current_org_id()).

-- 1. fee_tiers.eligibility_rules ---------------------------------------------
alter table public.fee_tiers
  add column if not exists eligibility_rules jsonb not null default '[]'::jsonb;

-- 2. commitments (per-org definitions) ---------------------------------------
create table if not exists public.commitments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  display_name text not null,
  description text,
  data_type text not null check (data_type in ('integer', 'boolean')),
  min_value integer,
  max_value integer,
  default_value jsonb,
  year integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name, year),
  -- Composite unique needed so member_commitments can build a composite FK
  -- to (id, org_id) — enforces cross-org integrity at the DB level even when
  -- a service-role write attempts to mismatch orgs.
  unique (id, org_id)
);
create index if not exists commitments_org_year_idx on public.commitments (org_id, year);

alter table public.commitments enable row level security;
create policy commitments_select_org on public.commitments
  for select to authenticated
  using (org_id = public.current_org_id());

-- 3. member_commitments ------------------------------------------------------
-- The commitment_id FK is composite — (commitment_id, org_id) → commitments(id, org_id)
-- so a write can never reference a commitment that belongs to a different org.
create table if not exists public.member_commitments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  commitment_id uuid not null,
  value jsonb not null,
  year integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (member_id, commitment_id, year),
  foreign key (commitment_id, org_id)
    references public.commitments (id, org_id) on delete cascade
);
create index if not exists member_commitments_member_idx on public.member_commitments (member_id, year);
create index if not exists member_commitments_org_idx on public.member_commitments (org_id, year);

alter table public.member_commitments enable row level security;
create policy member_commitments_select_org on public.member_commitments
  for select to authenticated
  using (org_id = public.current_org_id());

-- 4. add_ons -----------------------------------------------------------------
create table if not exists public.add_ons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  display_name text not null,
  description text,
  amount numeric(10,2),
  purchase_method text not null check (purchase_method in ('givebutter', 'crowded', 'none')),
  external_ref text,
  counts_for_tier_eligibility boolean not null default false,
  year integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name, year),
  -- Composite unique needed so member_add_ons can build a composite FK
  -- to (id, org_id) — enforces cross-org integrity at the DB level.
  unique (id, org_id)
);
create index if not exists add_ons_org_year_idx on public.add_ons (org_id, year);

alter table public.add_ons enable row level security;
create policy add_ons_select_org on public.add_ons
  for select to authenticated
  using (org_id = public.current_org_id());

-- 5. member_add_ons ----------------------------------------------------------
-- The add_on_id FK is composite — (add_on_id, org_id) → add_ons(id, org_id)
-- so a write can never reference an add-on that belongs to a different org.
create table if not exists public.member_add_ons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  add_on_id uuid not null,
  status text not null check (status in ('pending', 'purchased', 'refunded')),
  purchased_at timestamptz,
  refunded_at timestamptz,
  external_transaction_ref text,
  source text not null check (source in ('webhook', 'admin_attestation')),
  attested_by uuid references public.profiles(id),
  year integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (member_id, add_on_id, year),
  foreign key (add_on_id, org_id)
    references public.add_ons (id, org_id) on delete cascade
);
create index if not exists member_add_ons_member_idx on public.member_add_ons (member_id, year);
create index if not exists member_add_ons_addon_idx on public.member_add_ons (add_on_id, status);
create index if not exists member_add_ons_org_idx on public.member_add_ons (org_id, year);

alter table public.member_add_ons enable row level security;
create policy member_add_ons_select_org on public.member_add_ons
  for select to authenticated
  using (org_id = public.current_org_id());
