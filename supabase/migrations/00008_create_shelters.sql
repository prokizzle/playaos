-- Shelters: member-owned shelters with RV specifications
CREATE TABLE shelters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  pod_id UUID REFERENCES pods(id) ON DELETE SET NULL,

  -- Basic info
  name TEXT,
  shelter_type TEXT NOT NULL CHECK (shelter_type IN ('rv', 'shiftpod', 'tent', 'hexayurt', 'other')),

  -- RV-specific
  rv_length_ft INT,
  rv_amperage INT CHECK (rv_amperage IN (30, 50)),

  -- Capacity
  max_occupants INT DEFAULT 1,

  -- Placement (Phase 2)
  map_x INT,
  map_y INT,

  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER shelters_updated_at
  BEFORE UPDATE ON shelters
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_shelters_owner ON shelters(owner_member_id);
CREATE INDEX idx_shelters_pod ON shelters(pod_id);
CREATE INDEX idx_shelters_year ON shelters(year);
