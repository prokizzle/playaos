-- profiles.name is a generated column from first_name + last_name.
-- The old sync trigger attempts to assign NEW.name during updates, which
-- Postgres rejects for generated columns.

DROP TRIGGER IF EXISTS profiles_sync_name ON profiles;
DROP FUNCTION IF EXISTS sync_profile_name_from_parts();
