-- Remove the pods feature entirely.
-- Drops the pod_id FK from shelters, then drops the pods table.

-- 1. Drop the FK constraint and column on shelters
ALTER TABLE shelters DROP CONSTRAINT IF EXISTS shelters_pod_id_fkey;
ALTER TABLE shelters DROP COLUMN IF EXISTS pod_id;

-- 2. Drop the pods table (cascade removes indexes, triggers, RLS policies)
DROP TABLE IF EXISTS pods CASCADE;
