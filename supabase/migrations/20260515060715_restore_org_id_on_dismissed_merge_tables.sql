-- PLA-478: Restore `org_id` on `dismissed_duplicates` + `account_merge_logs`.
--
-- The original `remote_schema.sql` defined both tables with
-- `org_id uuid NOT NULL` plus FK to `organizations(id)` and RLS policies
-- gating on the column. At some point the columns were dropped on prod
-- outside the migration history — the Drizzle schema
-- (`packages/db/src/schema/schema.ts`) still declares `orgId`, the RLS
-- policies still reference `org_id`, but the columns themselves were
-- gone. The RLS policies were dormant (any execution would crash with
-- SQLSTATE 42703), and Drizzle would have failed at the first
-- production query that hit either table.
--
-- Fixing both directions at once: ADD COLUMN restores the schema to
-- match Drizzle + the RLS policy contract.
--
-- FK behavior: default `NO ACTION` (the same as the original
-- `remote_schema.sql` definition). Earlier draft used `ON DELETE
-- CASCADE` — that would silently delete admin-audit rows on org
-- deletion, which is the wrong policy for audit-style tables AND
-- diverges from what the Drizzle schema declares.
--
-- Safe because:
--   - Both tables are currently empty on prod (`SELECT count(*)` = 0).
--   - No `organizations` row exists yet either — the FK will never
--     constrain anything until a tenant is seeded.
--   - NOT NULL with no DEFAULT works on an empty table.
--
-- After this migration, the RLS policies on these tables become
-- functional. Application code (admin duplicate-detection /
-- account-merge flows) writes through `dbAdmin` (service_role bypasses
-- RLS), so write paths are unchanged.

-- IF NOT EXISTS makes this idempotent. The migration's narrative is
-- correct for the prod environment where the columns were dropped
-- out-of-band — but the base remote_schema.sql snapshot still declares
-- both columns, so on any fresh DB (local supabase reset, Supabase
-- preview branches, CI fixtures) the column already exists and the
-- unconditional ADD COLUMN fails with SQLSTATE 42701.
ALTER TABLE public.dismissed_duplicates
  ADD COLUMN IF NOT EXISTS org_id uuid NOT NULL
  REFERENCES public.organizations(id);

ALTER TABLE public.account_merge_logs
  ADD COLUMN IF NOT EXISTS org_id uuid NOT NULL
  REFERENCES public.organizations(id);
