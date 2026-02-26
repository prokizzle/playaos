-- Configurable custom fields: store camp-specific profile/application data in JSONB
-- so deployments can define what to collect without schema changes.
-- See docs/PRD-configurable-custom-fields-jsonb.md

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN profiles.custom_fields IS 'Configurable key-value data (dietary, tshirt_size, playa_name, etc.). Field definitions in camp_settings.profile_custom_field_definitions.';

ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN applications.custom_fields IS 'Configurable application form data (why_join, shelter_type, build_skills, etc.). Field definitions in camp_settings.application_custom_field_definitions.';

-- Optional: GIN index if we filter/segment by custom_fields often
CREATE INDEX IF NOT EXISTS idx_profiles_custom_fields ON profiles USING gin (custom_fields);
CREATE INDEX IF NOT EXISTS idx_applications_custom_fields ON applications USING gin (custom_fields);
