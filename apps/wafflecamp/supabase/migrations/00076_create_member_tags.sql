-- Migration: Create member tags/labels system
-- Allows admins to tag members with labels like "Responsible Adult", "Council", etc.

-- Available tags
CREATE TABLE member_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  color TEXT DEFAULT 'neutral', -- badge color: primary, secondary, accent, neutral, info, success, warning, error
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Tag assignments to members
CREATE TABLE member_tag_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES member_tags(id) ON DELETE CASCADE,
  assigned_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, tag_id)
);

-- Indexes
CREATE INDEX idx_member_tag_assignments_user ON member_tag_assignments(user_id);
CREATE INDEX idx_member_tag_assignments_tag ON member_tag_assignments(tag_id);

-- RLS
ALTER TABLE member_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_tag_assignments ENABLE ROW LEVEL SECURITY;

-- Tags are viewable by all authenticated users
CREATE POLICY "Authenticated users can view tags" ON member_tags
  FOR SELECT USING (auth.role() = 'authenticated');

-- Only admins can manage tags
CREATE POLICY "Admins can manage tags" ON member_tags
  FOR ALL USING (is_admin());

-- Tag assignments viewable by all authenticated users
CREATE POLICY "Authenticated users can view tag assignments" ON member_tag_assignments
  FOR SELECT USING (auth.role() = 'authenticated');

-- Only admins can manage tag assignments
CREATE POLICY "Admins can manage tag assignments" ON member_tag_assignments
  FOR ALL USING (is_admin());

-- Seed initial tags
INSERT INTO member_tags (name, description, color) VALUES
  ('Responsible Adult', 'Designated responsible adult for camp operations', 'warning'),
  ('Council', 'Camp council member with decision-making authority', 'primary'),
  ('Camp Admin', 'Administrative role with system access', 'secondary');

COMMENT ON TABLE member_tags IS 'Available tags/labels that can be assigned to members';
COMMENT ON TABLE member_tag_assignments IS 'Junction table linking members to their assigned tags';
