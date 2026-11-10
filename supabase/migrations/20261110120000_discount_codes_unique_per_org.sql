-- playa-0i3qp.11.11: a discount code is unique within its camp, not across every camp.
--
-- discount_codes_code_key made a code global, so two camps could not both offer "EARLYBIRD".
-- Redemption already looks a code up by org_id, and every writer stores the code uppercased, so
-- the key moves to (org_id, upper(code)): unique per camp and case-insensitive. Event ownership
-- stays the discount_code_events link (ADR-129); this migration adds no column.
--
-- Additive for the deployed code: every existing row is already unique on the new key (prod
-- check 2026-11-10: 22 codes, all uppercase, no duplicates per org or across orgs). The new
-- index is created before the old constraint is dropped, so uniqueness never lapses.
--
-- Supabase applies each migration transactionally, so the index build cannot use CONCURRENTLY.
-- The table is small (22 rows on 2026-11-10), so the build's write lock is brief.
-- squawk-ignore-file require-concurrent-index-creation
SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE UNIQUE INDEX IF NOT EXISTS discount_codes_org_id_code_key
  ON public.discount_codes (org_id, upper(code));

ALTER TABLE public.discount_codes DROP CONSTRAINT IF EXISTS discount_codes_code_key;
