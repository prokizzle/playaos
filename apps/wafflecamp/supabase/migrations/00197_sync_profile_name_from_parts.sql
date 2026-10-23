-- Auto-sync profiles.name from first_name + last_name whenever either changes.
-- This ensures the denormalized name field stays in sync across all code paths
-- (apply wizard, member onboarding, profile edit, admin inline edit, etc.)
-- without requiring every action to remember to update it.

CREATE OR REPLACE FUNCTION sync_profile_name_from_parts()
RETURNS TRIGGER AS $$
DECLARE
  computed_name TEXT;
BEGIN
  -- Only sync if first_name or last_name actually changed
  IF NEW.first_name IS DISTINCT FROM OLD.first_name OR NEW.last_name IS DISTINCT FROM OLD.last_name THEN
    computed_name := TRIM(COALESCE(NEW.first_name, '') || ' ' || COALESCE(NEW.last_name, ''));
    -- Only update name if result is non-empty (preserves existing name if both parts are null/empty)
    IF computed_name <> '' THEN
      NEW.name := computed_name;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER profiles_sync_name
  BEFORE UPDATE ON profiles
  FOR EACH ROW
  EXECUTE FUNCTION sync_profile_name_from_parts();
