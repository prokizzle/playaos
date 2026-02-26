-- Migration: Create Scholarships Table
-- Scholarships are Givebutter promo code discounts assigned to specific members.
-- Each member gets a unique promo code, and when they use it, the scholarship is marked as used.

-- ============================================
-- CREATE SCHOLARSHIP STATUS TYPE
-- ============================================
DO $$ BEGIN
  CREATE TYPE scholarship_status AS ENUM ('assigned', 'used', 'expired');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ============================================
-- CREATE SCHOLARSHIPS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS scholarships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  promo_code TEXT NOT NULL,
  discount_amount DECIMAL(10,2) NOT NULL,
  reason TEXT,
  status scholarship_status NOT NULL DEFAULT 'assigned',
  year INT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  -- One scholarship per member per year
  CONSTRAINT unique_scholarship_per_member_year UNIQUE(user_id, year)
);

-- ============================================
-- CREATE INDEXES
-- ============================================
CREATE INDEX IF NOT EXISTS idx_scholarships_user ON scholarships(user_id);
CREATE INDEX IF NOT EXISTS idx_scholarships_year ON scholarships(year);
CREATE INDEX IF NOT EXISTS idx_scholarships_status ON scholarships(status);
CREATE INDEX IF NOT EXISTS idx_scholarships_promo_code ON scholarships(promo_code);

-- ============================================
-- RLS POLICIES
-- ============================================
ALTER TABLE scholarships ENABLE ROW LEVEL SECURITY;

-- Admins with finance role can manage all scholarships
CREATE POLICY "Admin full access" ON scholarships
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.id = auth.uid()
    AND (profiles.role IN ('admin', 'super_admin') OR 'finance' = ANY(profiles.admin_roles))
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.id = auth.uid()
    AND (profiles.role IN ('admin', 'super_admin') OR 'finance' = ANY(profiles.admin_roles))
  )
);

-- Members can view their own scholarships
CREATE POLICY "Members can view own scholarships" ON scholarships
FOR SELECT TO authenticated
USING (user_id = auth.uid());

-- Service role can do everything (for webhooks)
CREATE POLICY "Service role full access" ON scholarships
FOR ALL TO service_role
USING (true)
WITH CHECK (true);

-- ============================================
-- TRIGGER: UPDATE updated_at
-- ============================================
CREATE OR REPLACE FUNCTION update_scholarships_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_scholarships_updated_at ON scholarships;
CREATE TRIGGER trigger_update_scholarships_updated_at
  BEFORE UPDATE ON scholarships
  FOR EACH ROW
  EXECUTE FUNCTION update_scholarships_updated_at();

-- ============================================
-- COMMENTS
-- ============================================
COMMENT ON TABLE scholarships IS 'Scholarship promo codes assigned to members for camp dues discounts';
COMMENT ON COLUMN scholarships.promo_code IS 'Unique Givebutter promo code for this scholarship';
COMMENT ON COLUMN scholarships.discount_amount IS 'Dollar amount of the discount';
COMMENT ON COLUMN scholarships.reason IS 'Reason for awarding the scholarship (e.g., financial hardship, volunteer contribution)';
COMMENT ON COLUMN scholarships.status IS 'assigned = waiting to be used, used = discount applied, expired = no longer valid';
COMMENT ON COLUMN scholarships.used_at IS 'Timestamp when the scholarship was used via webhook';
