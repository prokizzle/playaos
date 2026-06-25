-- PLA-836 (207a): persistent source→target id map for the migration execute engine.
--
-- Serves two jobs the runner needs: (1) re-run idempotency — a source row already mapped is
-- skipped instead of re-inserted; (2) cross-run FK resolution — seeds the in-memory lookup the
-- 833 resolvers consume (source member_id → new profile id), including rows imported in a prior run.
--
-- Writes go through dbAdmin (the server-side runner), which bypasses RLS, so only a tenant-scoped
-- SELECT policy is granted — no client INSERT/UPDATE/DELETE.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

create table public.migration_id_map (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  source_table text not null,
  source_uuid text not null,
  target_id uuid not null,
  created_at timestamptz not null default now(),
  constraint migration_id_map_org_source_unique unique (org_id, source_table, source_uuid)
);

create index migration_id_map_org_source_table_idx on public.migration_id_map (org_id, source_table);

alter table public.migration_id_map enable row level security;

drop policy if exists "migration_id_map_select" on public.migration_id_map;
create policy "migration_id_map_select" on public.migration_id_map
  for select to authenticated
  using (org_id = public.current_org_id());
