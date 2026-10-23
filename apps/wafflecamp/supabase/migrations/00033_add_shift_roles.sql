-- Add role column to shift_signups for tracking role assignments
-- Roles: lead, grill_master, batter_maker, fluffer, volunteer (default)

ALTER TABLE shift_signups
ADD COLUMN role TEXT DEFAULT 'volunteer'
CHECK (role IN ('lead', 'grill_master', 'batter_maker', 'fluffer', 'volunteer'));

-- Index for querying by role (e.g., finding all leads)
CREATE INDEX idx_shift_signups_role ON shift_signups(role);

COMMENT ON COLUMN shift_signups.role IS 'Role within the shift: lead (responsible adult), grill_master, batter_maker, fluffer, or volunteer';
