-- Migration: Chat Groups & Phone Verification
-- Phase 3: Secure WhatsApp/Telegram Automation

-- Chat groups table for managing external platform links
CREATE TABLE IF NOT EXISTS chat_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform TEXT NOT NULL CHECK (platform IN ('whatsapp', 'telegram', 'discord', 'signal')),
  name TEXT NOT NULL,
  description TEXT,
  invite_link TEXT NOT NULL,
  role_required TEXT, -- 'admin', 'member', 'build_crew', etc.
  status_required TEXT, -- 'active', 'approved', etc.
  requires_build_crew BOOLEAN DEFAULT false,
  requires_attending BOOLEAN DEFAULT false,
  is_active BOOLEAN DEFAULT true,
  display_order INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Phone verifications for OTP-based access
CREATE TABLE IF NOT EXISTS phone_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  phone_number TEXT NOT NULL,
  country_code TEXT DEFAULT '+1',
  otp_code TEXT,
  otp_expires_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  verification_attempts INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id)
);

-- Track which chat groups users have accessed
CREATE TABLE IF NOT EXISTS chat_group_access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  chat_group_id UUID NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
  accessed_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS Policies
ALTER TABLE chat_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE phone_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_group_access_logs ENABLE ROW LEVEL SECURITY;

-- Chat groups visible to all authenticated users (but links gated by logic)
DROP POLICY IF EXISTS "Chat groups visible to authenticated" ON chat_groups;
CREATE POLICY "Chat groups visible to authenticated"
  ON chat_groups
  FOR SELECT
  TO authenticated
  USING (is_active = true);

-- Admins can manage chat groups
DROP POLICY IF EXISTS "Admins can manage chat groups" ON chat_groups;
CREATE POLICY "Admins can manage chat groups"
  ON chat_groups
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Users can only see their own phone verification
DROP POLICY IF EXISTS "Users can manage own phone verification" ON phone_verifications;
CREATE POLICY "Users can manage own phone verification"
  ON phone_verifications
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid());

-- Admins can view all phone verifications
DROP POLICY IF EXISTS "Admins can view phone verifications" ON phone_verifications;
CREATE POLICY "Admins can view phone verifications"
  ON phone_verifications
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Users can log their own access
DROP POLICY IF EXISTS "Users can log chat access" ON chat_group_access_logs;
CREATE POLICY "Users can log chat access"
  ON chat_group_access_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

-- Admins can view all access logs
DROP POLICY IF EXISTS "Admins can view access logs" ON chat_group_access_logs;
CREATE POLICY "Admins can view access logs"
  ON chat_group_access_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Indexes
CREATE INDEX IF NOT EXISTS idx_chat_groups_platform ON chat_groups(platform);
CREATE INDEX IF NOT EXISTS idx_chat_groups_active ON chat_groups(is_active);
CREATE INDEX IF NOT EXISTS idx_phone_verifications_user ON phone_verifications(user_id);
CREATE INDEX IF NOT EXISTS idx_phone_verifications_phone ON phone_verifications(phone_number);
CREATE INDEX IF NOT EXISTS idx_chat_access_logs_user ON chat_group_access_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_chat_access_logs_group ON chat_group_access_logs(chat_group_id);

-- Insert default chat groups (can be customized by admins)
INSERT INTO chat_groups (platform, name, description, invite_link, role_required, requires_build_crew, display_order)
SELECT * FROM (VALUES
  ('whatsapp', 'Main Camp Chat', 'General announcements and camp-wide discussion', 'https://chat.whatsapp.com/placeholder', 'member', false, 1),
  ('whatsapp', 'Build Team', 'Build week coordination and planning', 'https://chat.whatsapp.com/placeholder', 'member', true, 2),
  ('telegram', 'Announcements', 'One-way broadcast channel for important updates', 'https://t.me/placeholder', 'member', false, 3)
) AS v(platform, name, description, invite_link, role_required, requires_build_crew, display_order)
WHERE NOT EXISTS (SELECT 1 FROM chat_groups LIMIT 1);

-- Comments
COMMENT ON TABLE chat_groups IS 'External chat platform groups with role-based access';
COMMENT ON TABLE phone_verifications IS 'OTP verification for phone numbers before accessing chat';
COMMENT ON TABLE chat_group_access_logs IS 'Track when users access chat group links';
