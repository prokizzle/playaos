-- PLA-1060: track the Resend message id per send so the inbound delivery
-- webhook can resolve events back to the originating email_logs row.
-- Additive alongside the existing SES-era ses_message_id column (SES is
-- still a configured provider) — no rename.
--
-- This file is listed in --exclude-path in .github/workflows/lint-postgres-migrations.yml,
-- for the same unactionable rule documented in 20260803240000_member_tags_org_scoped_unique.sql:
--   * disallowed-unique-constraint -- its fix is CREATE UNIQUE INDEX CONCURRENTLY, and
--     CONCURRENTLY cannot run inside a transaction, which is how Supabase applies every
--     migration file (.squawk.toml assume_in_transaction = true).
--
-- No data audit concern: public.email_logs is 128 kB / 6 rows in prod (checked 2026-08-14),
-- so the brief write-block this index creation takes is momentary.
SET lock_timeout = '2s';
SET statement_timeout = '2min';

alter table "public"."email_logs"
  add column "provider_message_id" text;

create unique index "idx_email_logs_provider_message_id"
  on "public"."email_logs" using btree ("provider_message_id")
  where ("provider_message_id" is not null);
