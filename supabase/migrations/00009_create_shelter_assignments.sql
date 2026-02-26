-- Shelter assignments: member-to-shelter assignments
CREATE TABLE shelter_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shelter_id UUID REFERENCES shelters(id) ON DELETE CASCADE NOT NULL,
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  is_owner BOOLEAN DEFAULT false,
  status TEXT DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(shelter_id, member_id)
);

CREATE TRIGGER shelter_assignments_updated_at
  BEFORE UPDATE ON shelter_assignments
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_shelter_assignments_shelter ON shelter_assignments(shelter_id);
CREATE INDEX idx_shelter_assignments_member ON shelter_assignments(member_id);
