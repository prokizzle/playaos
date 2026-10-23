-- Track when a shift signup was force-assigned despite a conflict
-- This allows us to show a visual warning in the UI

ALTER TABLE shift_signups
ADD COLUMN force_assigned BOOLEAN DEFAULT false;

COMMENT ON COLUMN shift_signups.force_assigned IS 'True if this signup was force-assigned by an admin despite an availability conflict';
