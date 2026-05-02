-- PLA-336: enable citext for case-insensitive email columns.
--
-- Problem: profiles.email and email_broadcast_recipients.email are `text`,
-- so `nick@camp.com` and `Nick@camp.com` are distinct values at the DB
-- layer. Lookups had to defensively `.toLowerCase()` (see
-- src/lib/webhooks/givebutter.ts) and even then a misnormalized insert
-- could create a duplicate row that the case-sensitive index wouldn't
-- collapse.
--
-- citext is a built-in case-insensitive text type. Comparisons and
-- unique constraints operate case-insensitively transparently — no
-- query changes required. After this migration, `eq(profiles.email, X)`
-- matches regardless of the case of either side.
--
-- Postgres can't ALTER a column referenced by a view, so this migration
-- captures dependent view definitions at runtime via pg_get_viewdef,
-- drops them, alters the type, then recreates from the captured defs.
-- This keeps the migration robust to any view-definition drift between
-- environments.

CREATE EXTENSION IF NOT EXISTS citext;

-- The 7 views in this list directly reference profiles.email or
-- email_broadcast_recipients.email. No other views depend transitively
-- on them (verified via pg_depend at write time).
CREATE TEMP TABLE _pla336_view_defs AS
SELECT
  format('%I.%I', schemaname, viewname) AS qualified_name,
  pg_get_viewdef(format('%I.%I', schemaname, viewname)::regclass, true) AS definition
FROM pg_views
WHERE schemaname = 'public'
  AND viewname IN (
    'liability_alerts',
    'member_current_year',
    'member_dues_status',
    'shift_gap_members',
    'ticket_gaps',
    'user_payment_breakdown',
    'user_payment_status'
  );

-- Drop the existing email index — its `text_ops` opclass is incompatible
-- with citext, so we drop now and recreate with the citext default below.
DROP INDEX IF EXISTS idx_profiles_email;

-- Drop the dependent views so ALTER COLUMN can proceed.
DROP VIEW IF EXISTS public.liability_alerts;
DROP VIEW IF EXISTS public.member_current_year;
DROP VIEW IF EXISTS public.member_dues_status;
DROP VIEW IF EXISTS public.shift_gap_members;
DROP VIEW IF EXISTS public.ticket_gaps;
DROP VIEW IF EXISTS public.user_payment_breakdown;
DROP VIEW IF EXISTS public.user_payment_status;

ALTER TABLE profiles ALTER COLUMN email TYPE citext;
ALTER TABLE email_broadcast_recipients ALTER COLUMN email TYPE citext;

-- Recreate the email lookup index. citext columns use the default
-- citext_ops opclass when no explicit opclass is given.
CREATE INDEX idx_profiles_email ON profiles USING btree (email);

-- Recreate views from captured definitions.
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN SELECT qualified_name, definition FROM _pla336_view_defs LOOP
    EXECUTE 'CREATE VIEW ' || rec.qualified_name || ' AS ' || rec.definition;
  END LOOP;
END $$;
