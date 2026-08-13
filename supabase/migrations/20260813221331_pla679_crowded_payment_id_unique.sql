-- PLA-679: Crowded webhook -> member_add_ons wiring needs a DB-level idempotency key
-- on payments.crowded_payment_id, mirroring the existing
-- payments_givebutter_transaction_id_key constraint, so a redelivered
-- collect.payment.succeeded event upserts the same row instead of racing a
-- second insert.
--
-- This file is listed in --exclude-path in .github/workflows/lint-postgres-migrations.yml,
-- for the same two unactionable rules documented in
-- 20260803240000_member_tags_org_scoped_unique.sql:
--   * constraint-missing-not-valid -- Postgres has no NOT VALID form for UNIQUE; the rule
--     only applies to CHECK and FOREIGN KEY constraints.
--   * disallowed-unique-constraint -- its fix is CREATE UNIQUE INDEX CONCURRENTLY followed by
--     ADD CONSTRAINT ... USING INDEX, and CONCURRENTLY cannot run inside a transaction, which
--     is how Supabase applies every migration file (.squawk.toml assume_in_transaction = true).
--
-- No data audit concern: public.payments is 104 kB / 12 rows in prod (checked 2026-08-13), so
-- the ACCESS EXCLUSIVE lock this takes is momentary.
SET lock_timeout = '2s';
SET statement_timeout = '2min';

alter table public.payments
  add constraint payments_crowded_payment_id_key unique (crowded_payment_id);
