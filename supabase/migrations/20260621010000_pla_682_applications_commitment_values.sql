-- PLA-682: carry apply-time commitment values on the application so they can be
-- seeded into member_commitments when the application is approved. Nullable jsonb,
-- keyed by commitment id → value (integer or boolean per the commitment dataType).
-- Adding a column with a constant default is metadata-only in PG11+ (no table rewrite),
-- but bound the locks anyway so a contended deploy fails fast instead of stalling.
set lock_timeout = '2s';
set statement_timeout = '20s';

alter table public.applications
  add column if not exists commitment_values jsonb default '{}'::jsonb;
