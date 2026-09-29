-- Validate the dues_payments_user_id_profiles_fkey constraint added NOT VALID in
-- 20260928230000_pla1153_dues_payments_user_id_restrict_fk.sql.
--
-- Kept in its own migration so the validation scan (which reads the whole table
-- under a lock) does not share a transaction with the ADD CONSTRAINT — that
-- combination blocks reads for the duration of the scan.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE public.dues_payments
  VALIDATE CONSTRAINT dues_payments_user_id_profiles_fkey;
