-- Fix RLS policy: require caller to actually be an admin
DROP POLICY "Admins manage own contact sync" ON google_contact_sync;

CREATE POLICY "Admins manage own contact sync"
  ON google_contact_sync
  FOR ALL
  TO authenticated
  USING (
    admin_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  )
  WITH CHECK (
    admin_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Add updated_at trigger (reuses existing function from 00001)
CREATE TRIGGER set_google_contact_sync_updated_at
  BEFORE UPDATE ON google_contact_sync
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();
