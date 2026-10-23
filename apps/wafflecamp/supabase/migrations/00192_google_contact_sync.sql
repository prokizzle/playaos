-- Google contact sync tracking table
CREATE TABLE google_contact_sync (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  google_resource_name text NOT NULL DEFAULT '',
  synced_at timestamptz,
  sync_status text NOT NULL DEFAULT 'pending'
    CHECK (sync_status IN ('pending', 'synced', 'failed', 'deleted')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (admin_user_id, profile_id)
);

ALTER TABLE google_contact_sync ENABLE ROW LEVEL SECURITY;

-- Admins can manage their own sync records
CREATE POLICY "Admins manage own contact sync"
  ON google_contact_sync
  FOR ALL
  TO authenticated
  USING (admin_user_id = auth.uid())
  WITH CHECK (admin_user_id = auth.uid());

-- Indexes for common queries
CREATE INDEX idx_google_contact_sync_admin ON google_contact_sync(admin_user_id);
CREATE INDEX idx_google_contact_sync_status ON google_contact_sync(admin_user_id, sync_status);
