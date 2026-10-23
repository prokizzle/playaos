-- Migration: Add shift capabilities to profiles
-- Per NotebookLM: Role Capability Filter (DJ, Lead, Grill Master)
-- Allows filtering members by what shift roles they're qualified to perform

-- Add shift_capabilities array to profiles
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS shift_capabilities TEXT[] DEFAULT '{}';

-- Create index for capability filtering
CREATE INDEX IF NOT EXISTS idx_profiles_shift_capabilities ON profiles USING GIN (shift_capabilities);

-- Add helpful comment
COMMENT ON COLUMN profiles.shift_capabilities IS 'Array of shift role capabilities: lead, grill_master, batter_maker, fluffer, dj';
