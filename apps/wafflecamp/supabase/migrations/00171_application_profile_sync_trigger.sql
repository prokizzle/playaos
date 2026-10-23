-- Application ↔ Profile Status Sync Trigger
-- Second line of defense: enforces valid (application_status, profile_status) pairs
-- at the database level, catching any code path that bypasses TypeScript contracts.

CREATE OR REPLACE FUNCTION check_application_profile_sync()
RETURNS TRIGGER AS $$
DECLARE
  app_status TEXT;
  current_year INT := EXTRACT(YEAR FROM NOW())::INT;
BEGIN
  -- Look up the user's current-year application status
  SELECT status INTO app_status
  FROM applications
  WHERE user_id = NEW.id
    AND year = current_year
  LIMIT 1;

  -- Skip check if no application exists (e.g., admin-only profiles)
  IF app_status IS NULL THEN
    RETURN NEW;
  END IF;

  -- Validate the (application_status, profile_status) pair
  IF (app_status, NEW.status) NOT IN (
    ('draft', 'registered'),
    ('pending', 'pending'),
    ('invite_sent', 'invite_sent'),
    ('interview_scheduled', 'interview_scheduled'),
    ('interviewed', 'interviewed'),
    ('approved', 'approved'),
    ('approved', 'active'),
    ('waitlisted', 'waitlisted'),
    ('rejected', 'rejected')
  ) THEN
    RAISE EXCEPTION 'Application/profile status desync: (%, %) is not a valid pair',
      app_status, NEW.status;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Fire only when the status column actually changes
CREATE TRIGGER trg_check_application_profile_sync
  BEFORE UPDATE OF status ON profiles
  FOR EACH ROW
  WHEN (NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION check_application_profile_sync();
