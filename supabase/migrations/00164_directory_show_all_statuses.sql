-- Show all members in camp directory regardless of status
-- Previously filtered to status = 'active' only, which hid
-- members who hadn't completed onboarding or were inactive.

DROP POLICY IF EXISTS "profiles_read_directory" ON profiles;

CREATE POLICY "profiles_read_directory" ON profiles FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND role IN ('member', 'admin', 'super_admin')
  );
