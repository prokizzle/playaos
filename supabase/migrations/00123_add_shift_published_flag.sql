-- Add draft/published mode for shifts
-- Shifts start as drafts (not visible to members) until explicitly published

ALTER TABLE shifts
ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT false;

COMMENT ON COLUMN shifts.is_published IS 'Whether the shift is visible to members. Drafts are only visible to admins.';

-- Index for member-facing queries that filter by is_published
CREATE INDEX IF NOT EXISTS idx_shifts_published ON shifts(is_published) WHERE is_published = true;
