-- Add columns missing from payments table that exist in Drizzle schema (PR #242
-- schema consolidation) but were never written as migrations, causing runtime
-- errors on any query that selects from payments (e.g. admin activity feed).

SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS crowded_intent_id text,
  ADD COLUMN IF NOT EXISTS crowded_payment_id text,
  ADD COLUMN IF NOT EXISTS dues_collection_id uuid,
  ADD COLUMN IF NOT EXISTS payment_url text;
