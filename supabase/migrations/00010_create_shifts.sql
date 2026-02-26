-- Shift types
CREATE TABLE shift_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  duration_hours DECIMAL(4,2) DEFAULT 3,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed default shift types
INSERT INTO shift_types (name, description, duration_hours) VALUES
  ('Waffle/Bartending', 'Public-facing waffle and bar service', 3),
  ('Cook', 'Meal preparation', 4),
  ('Clean/Serve', 'Post-meal cleanup and serving', 3),
  ('Camp Shift', 'General camp duties', 2);

-- Shifts: individual shift slots
CREATE TABLE shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_type_id UUID REFERENCES shift_types(id) ON DELETE CASCADE NOT NULL,
  shift_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  max_slots INT DEFAULT 6,
  notes TEXT,
  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER shifts_updated_at
  BEFORE UPDATE ON shifts
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_shifts_date ON shifts(shift_date);
CREATE INDEX idx_shifts_year ON shifts(year);

-- Shift signups
CREATE TABLE shift_signups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID REFERENCES shifts(id) ON DELETE CASCADE NOT NULL,
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  signed_up_by UUID REFERENCES members(id),
  status TEXT DEFAULT 'signed_up' CHECK (status IN ('signed_up', 'confirmed', 'completed', 'no_show')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(shift_id, member_id)
);

CREATE TRIGGER shift_signups_updated_at
  BEFORE UPDATE ON shift_signups
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_shift_signups_shift ON shift_signups(shift_id);
CREATE INDEX idx_shift_signups_member ON shift_signups(member_id);
