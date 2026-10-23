-- Migration: Drop the orphaned SET NULL foreign key on dues_payments.user_id
--
-- dues_payments.user_id currently carries TWO foreign keys to profiles(id):
--   - payment_line_items_user_id_fkey  (ON DELETE SET NULL) — from 00057, the
--     original table's FK, kept alive under its old name through the 00058
--     payment_line_items -> dues_payments rename (renaming a table does not
--     rename its constraints).
--   - dues_payments_user_id_profiles_fkey (ON DELETE RESTRICT) — added in 00227
--     specifically so deleting a profile is blocked while dues_payments rows
--     still reference it, since user_id is an attribution column.
--
-- Postgres fires both triggers on a profile delete. The legacy SET NULL trigger
-- runs first, nulling dues_payments.user_id; the RESTRICT trigger then finds no
-- referencing rows left (already nulled) and passes. The result: profile
-- deletion silently orphans dues_payments rows instead of being blocked, which
-- is exactly what 00227 intended to prevent. This surfaced as a "Discounts
-- Applied" row showing "Unknown" on the admin scholarships page after a
-- duplicate member profile (created from a Givebutter ticket email that
-- differed from the payer's donor email) was deleted (WAFW-436).
--
-- Drop the dead legacy constraint so RESTRICT actually governs deletes.

ALTER TABLE public.dues_payments
  DROP CONSTRAINT IF EXISTS payment_line_items_user_id_fkey;
