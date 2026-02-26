-- Camp history: previous camps members have been part of
CREATE TABLE camp_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  camp_name TEXT NOT NULL,
  bm_camp_id TEXT,
  years INT[] NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER camp_history_updated_at
  BEFORE UPDATE ON camp_history
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_camp_history_member ON camp_history(member_id);
