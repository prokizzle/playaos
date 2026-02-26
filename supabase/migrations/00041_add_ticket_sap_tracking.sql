-- Migration: Add Ticket and SAP (Staff Access Pass) Tracking
-- Phase 2: Replaces "Ticket Survey Responses" and SAP tracking from legacy Ops spreadsheet

-- Add ticket_status enum
CREATE TYPE ticket_status AS ENUM (
  'have_ticket',
  'need_ticket',
  'step_enrolled',
  'low_income_approved'
);

-- Add ticket tracking columns to profiles
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS ticket_status ticket_status DEFAULT 'need_ticket',
ADD COLUMN IF NOT EXISTS ticket_confirmation_number TEXT,
ADD COLUMN IF NOT EXISTS ticket_notes TEXT;

-- Create SAP (Staff Access Pass / Vehicle Pass) tracking table
-- Camp has a limited allocation of vehicle passes
CREATE TABLE IF NOT EXISTS sap_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE),
  total_allocated INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(year)
);

-- Track individual SAP assignments to members
CREATE TABLE IF NOT EXISTS sap_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE),
  vehicle_description TEXT, -- e.g., "White Ford F-150", "24ft RV"
  license_plate TEXT,
  arrival_date DATE,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, year)
);

-- View for ticket gap reporting: members who are confirmed but need tickets
CREATE OR REPLACE VIEW ticket_gaps AS
SELECT
  p.id as user_id,
  p.name,
  p.email,
  p.ticket_status,
  p.status as member_status,
  a.status as application_status
FROM profiles p
LEFT JOIN applications a ON a.user_id = p.id
  AND a.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.ticket_status = 'need_ticket'
  AND (p.status = 'active' OR a.status = 'approved')
ORDER BY p.name;

-- View for SAP allocation summary
CREATE OR REPLACE VIEW sap_summary AS
SELECT
  sa.year,
  alloc.total_allocated,
  COUNT(sa.id) as assigned_count,
  alloc.total_allocated - COUNT(sa.id) as remaining,
  ARRAY_AGG(
    jsonb_build_object(
      'user_id', sa.user_id,
      'name', p.name,
      'vehicle', sa.vehicle_description
    )
  ) as assignments
FROM sap_allocations alloc
LEFT JOIN sap_assignments sa ON sa.year = alloc.year
LEFT JOIN profiles p ON p.id = sa.user_id
GROUP BY sa.year, alloc.total_allocated, alloc.year;

-- RLS Policies
ALTER TABLE sap_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sap_assignments ENABLE ROW LEVEL SECURITY;

-- Admins can manage SAP allocations
CREATE POLICY "Admins can manage SAP allocations"
  ON sap_allocations
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Admins can manage SAP assignments
CREATE POLICY "Admins can manage SAP assignments"
  ON sap_assignments
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Members can view their own SAP assignment
CREATE POLICY "Members can view own SAP assignment"
  ON sap_assignments
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Trigger to enforce SAP allocation limits
CREATE OR REPLACE FUNCTION check_sap_allocation_limit()
RETURNS TRIGGER AS $$
DECLARE
  current_count INTEGER;
  max_allocated INTEGER;
BEGIN
  -- Get current assignment count for the year
  SELECT COUNT(*) INTO current_count
  FROM sap_assignments
  WHERE year = NEW.year;

  -- Get max allocation for the year
  SELECT total_allocated INTO max_allocated
  FROM sap_allocations
  WHERE year = NEW.year;

  -- If no allocation record exists, allow (admin should create allocation first)
  IF max_allocated IS NULL THEN
    RETURN NEW;
  END IF;

  -- Check if we'd exceed the limit
  IF current_count >= max_allocated THEN
    RAISE EXCEPTION 'SAP allocation limit reached for year %. Maximum: %, Current: %',
      NEW.year, max_allocated, current_count;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enforce_sap_limit
  BEFORE INSERT ON sap_assignments
  FOR EACH ROW
  EXECUTE FUNCTION check_sap_allocation_limit();

-- Index for efficient queries
CREATE INDEX IF NOT EXISTS idx_profiles_ticket_status ON profiles(ticket_status);
CREATE INDEX IF NOT EXISTS idx_sap_assignments_year ON sap_assignments(year);
CREATE INDEX IF NOT EXISTS idx_sap_assignments_user ON sap_assignments(user_id);

-- Insert default SAP allocation for current year (admin can update)
INSERT INTO sap_allocations (year, total_allocated, notes)
VALUES (EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER, 20, 'Default allocation - update based on camp assignment')
ON CONFLICT (year) DO NOTHING;
