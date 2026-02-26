-- Split emergency contact into separate fields

ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS emergency_contact_name text,
ADD COLUMN IF NOT EXISTS emergency_contact_relationship text,
ADD COLUMN IF NOT EXISTS emergency_contact_phone text;

COMMENT ON COLUMN profiles.emergency_contact_name IS 'Name of emergency contact';
COMMENT ON COLUMN profiles.emergency_contact_relationship IS 'Relationship to emergency contact (e.g., Mother, Partner, Friend)';
COMMENT ON COLUMN profiles.emergency_contact_phone IS 'Phone number of emergency contact';

-- Note: Keeping the old emergency_contact field for now for backwards compatibility
-- Data migration can be done separately if needed
