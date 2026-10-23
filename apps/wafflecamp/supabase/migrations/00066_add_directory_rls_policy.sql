-- Add RLS policy for camp directory
-- Members need to see other members/admins for the directory page

-- Allow authenticated users to view profiles of active members and admins
CREATE POLICY "profiles_read_directory" ON profiles FOR SELECT
  USING (
    -- Only authenticated users can access the directory
    auth.uid() IS NOT NULL
    -- Only show active members and admins in directory
    AND role IN ('member', 'admin')
    AND status = 'active'
  );
