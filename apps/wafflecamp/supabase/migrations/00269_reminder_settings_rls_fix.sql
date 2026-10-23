-- Broaden reminder_settings RLS to handle pre- and post-CASL super_admin locations.
-- Some prod profiles still carry profiles.role = 'super_admin'; the CASL migration moves it
-- to profiles.admin_roles. Accept either, plus is_developer = true.

DROP POLICY IF EXISTS "admin_update_reminder_settings" ON public.reminder_settings;
DROP POLICY IF EXISTS "admin_insert_reminder_settings" ON public.reminder_settings;

CREATE POLICY "admin_update_reminder_settings"
  ON public.reminder_settings
  FOR UPDATE
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.id = auth.uid()
    AND (
      profiles.role = 'super_admin'
      OR profiles.admin_roles @> ARRAY['super_admin']::text[]
      OR profiles.is_developer = true
    )
  ));

CREATE POLICY "admin_insert_reminder_settings"
  ON public.reminder_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.id = auth.uid()
    AND (
      profiles.role = 'super_admin'
      OR profiles.admin_roles @> ARRAY['super_admin']::text[]
      OR profiles.is_developer = true
    )
  ));
