-- Migration: Stop dues_payments.user_id silently orphaning on profile delete
--
-- dues_payments.user_id is an attribution column — which profile the dues line
-- belongs to. It still carries the legacy `payment_line_items_user_id_fkey`
-- (ON DELETE SET NULL), left over from the payment_line_items -> dues_payments
-- rename (renaming a table does not rename its constraints). No replacement
-- foreign key was ever added, so deleting a profile silently nulls the
-- attribution and the admin dues/scholarships surfaces show "Unknown"
-- (PLA-1153; parity waffles-admin #601 / WAFW-436).
--
-- Drop the dead SET NULL constraint and add the intended RESTRICT constraint so
-- a profile with dues attribution cannot be deleted until it is resolved
-- (reassign or merge). This mirrors how the duplicate-profile remediation in
-- `mergeAccounts` now reassigns dues attribution rather than relying on a
-- silent null.
--
-- Add the constraint NOT VALID so the migration doesn't block writes while the
-- existing rows are checked; the validation scan runs in the next migration, on
-- its own transaction (adding and validating in one transaction blocks reads).

SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE public.dues_payments
  DROP CONSTRAINT IF EXISTS payment_line_items_user_id_fkey;

ALTER TABLE public.dues_payments
  ADD CONSTRAINT dues_payments_user_id_profiles_fkey
  FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT NOT VALID;
