-- Migrate is_747_alumni from dedicated column to custom_fields JSONB.
-- This is a camp-specific field that doesn't belong in the multi-tenant schema.

-- Step 1: Backfill custom_fields for any profiles where is_747_alumni = true
UPDATE profiles
SET custom_fields = jsonb_set(
  COALESCE(custom_fields, '{}'::jsonb),
  '{is747Alumni}',
  'true'::jsonb
)
WHERE is_747_alumni = true;

-- Step 2: Drop the dedicated column
ALTER TABLE profiles DROP COLUMN IF EXISTS is_747_alumni;
