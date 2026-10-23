-- Chat group invitations table
-- Tracks explicit member invitations to chat groups with notification history

CREATE TABLE chat_group_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_group_id UUID NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  invited_by_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  invited_at TIMESTAMPTZ DEFAULT NOW(),
  notification_sent_email BOOLEAN DEFAULT false,
  notification_sent_push BOOLEAN DEFAULT false,
  joined_at TIMESTAMPTZ,  -- Updated via trigger when user accesses the chat link
  UNIQUE(chat_group_id, user_id)
);

-- Indexes for common queries
CREATE INDEX idx_chat_group_invitations_chat_group_id ON chat_group_invitations(chat_group_id);
CREATE INDEX idx_chat_group_invitations_user_id ON chat_group_invitations(user_id);
CREATE INDEX idx_chat_group_invitations_joined_at ON chat_group_invitations(joined_at) WHERE joined_at IS NULL;

-- RLS policies
ALTER TABLE chat_group_invitations ENABLE ROW LEVEL SECURITY;

-- Admins can manage all invitations
CREATE POLICY "admins_manage_invitations" ON chat_group_invitations
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Users can view their own invitations
CREATE POLICY "users_view_own_invitations" ON chat_group_invitations
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Trigger function to mark invitation as joined when user accesses chat link
CREATE OR REPLACE FUNCTION mark_invitation_joined()
RETURNS TRIGGER AS $$
BEGIN
  -- When an access log is created, check if there's a pending invitation
  -- and mark it as joined
  UPDATE chat_group_invitations
  SET joined_at = NEW.accessed_at
  WHERE chat_group_id = NEW.chat_group_id
    AND user_id = NEW.user_id
    AND joined_at IS NULL;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger on chat_group_access_logs to auto-update joined_at
CREATE TRIGGER trigger_mark_invitation_joined
  AFTER INSERT ON chat_group_access_logs
  FOR EACH ROW
  EXECUTE FUNCTION mark_invitation_joined();

-- Grant permissions
GRANT SELECT, INSERT, UPDATE, DELETE ON chat_group_invitations TO authenticated;
