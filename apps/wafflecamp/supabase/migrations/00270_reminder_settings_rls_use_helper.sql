-- Replace inline admin-role checks on reminder_settings RLS with the canonical
-- current_user_has_role('super_admin') helper (covers admin_roles + is_developer
-- wildcard). Retain a small legacy fallback for prod profiles still carrying
-- profiles.role = 'super_admin' before the CASL migration ran for them.
-- Consolidates 00269's logic against the standard helper to keep authorization
-- semantics consistent across policies and reduce future drift.

DROP POLICY IF EXISTS "admin_update_reminder_settings" ON public.reminder_settings;
DROP POLICY IF EXISTS "admin_insert_reminder_settings" ON public.reminder_settings;

CREATE POLICY "admin_update_reminder_settings"
  ON public.reminder_settings
  FOR UPDATE
  TO authenticated
  USING (
    current_user_has_role('super_admin')
    OR EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'super_admin'
    )
  );

CREATE POLICY "admin_insert_reminder_settings"
  ON public.reminder_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    current_user_has_role('super_admin')
    OR EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'super_admin'
    )
  );
