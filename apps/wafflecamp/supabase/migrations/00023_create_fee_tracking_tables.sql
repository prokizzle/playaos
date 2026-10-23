-- Fee Assignments: tracks which fee tier each user has per year
-- Replaces the static fee_tier_id on members table

CREATE TABLE fee_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  year INT NOT NULL,
  fee_tier_id UUID NOT NULL REFERENCES fee_tiers(id),
  assigned_at TIMESTAMPTZ DEFAULT NOW(),
  assigned_by UUID REFERENCES auth.users(id),
  notes TEXT,
  UNIQUE(user_id, year)
);

CREATE INDEX idx_fee_assignments_user_year ON fee_assignments(user_id, year);
CREATE INDEX idx_fee_assignments_year ON fee_assignments(year);

-- Discounts Applied: tracks which discount codes each user has applied per year
-- Replaces the static discount_code_id on members table
-- Allows multiple discounts per user per year

CREATE TABLE discounts_applied (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  year INT NOT NULL,
  discount_code_id UUID NOT NULL REFERENCES discount_codes(id),
  applied_at TIMESTAMPTZ DEFAULT NOW(),
  applied_by UUID REFERENCES auth.users(id),
  UNIQUE(user_id, year, discount_code_id)
);

CREATE INDEX idx_discounts_applied_user_year ON discounts_applied(user_id, year);
CREATE INDEX idx_discounts_applied_year ON discounts_applied(year);
