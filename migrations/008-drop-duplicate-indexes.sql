-- migrations/008-drop-duplicate-indexes.sql
-- Drop indexes that duplicate existing unique constraint indexes.
-- Unique constraints in Postgres automatically create a backing index,
-- so an additional explicit index on the same column is redundant.

-- profiles.referral_code: covered by profiles_referral_code_key (unique constraint)
DROP INDEX IF EXISTS idx_profiles_referral_code;

-- applications.user_id: idx_applications_draft is identical to idx_applications_user
DROP INDEX IF EXISTS idx_applications_draft;

-- payments.givebutter_transaction_id: covered by payments_givebutter_transaction_id_key (unique constraint)
DROP INDEX IF EXISTS idx_payments_transaction;
