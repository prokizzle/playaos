SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.88: validate the marker resolution check that 20261110200000 added NOT VALID.
--
-- NOT VALID already checks every insert and update, so this changes no behaviour. It records that
-- the existing rows pass too (pg_constraint.convalidated = true), so the catalog states the rule the
-- table holds. VALIDATE CONSTRAINT takes SHARE UPDATE EXCLUSIVE: reads and writes continue while it
-- scans. A row that fails it aborts the migration, and the deploy, rather than leaving a constraint
-- the data does not meet.

ALTER TABLE public.transaction_reconciliation_skipped
  VALIDATE CONSTRAINT transaction_reconciliation_skipped_resolution_check;
