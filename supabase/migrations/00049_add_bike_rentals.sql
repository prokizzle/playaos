-- Migration: Bike Rental & Fleet Management
-- Phase 3: Integrates third-party rentals (DUST bikes) into the portal

-- Bike types available for rental
CREATE TABLE IF NOT EXISTS bike_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  daily_rate DECIMAL(10,2) NOT NULL DEFAULT 0,
  deposit_amount DECIMAL(10,2) NOT NULL DEFAULT 50.00,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert default bike types
INSERT INTO bike_types (name, description, daily_rate, deposit_amount) VALUES
  ('Standard', 'Basic cruiser bike for getting around the playa', 0, 50.00),
  ('Trike', 'Three-wheeled bike for extra stability', 0, 50.00),
  ('E-bike', 'Electric-assisted bike for easier riding', 25.00, 75.00)
ON CONFLICT (name) DO NOTHING;

-- Individual bikes in the fleet
CREATE TABLE IF NOT EXISTS bike_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bike_id TEXT NOT NULL UNIQUE, -- e.g., "B-104"
  type_id UUID NOT NULL REFERENCES bike_types(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'rented', 'maintenance', 'retired')),
  current_renter_id UUID REFERENCES profiles(id),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Bike rental records
CREATE TABLE IF NOT EXISTS bike_rentals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  bike_id UUID REFERENCES bike_inventory(id), -- Nullable until bike assigned at checkout
  type_id UUID NOT NULL REFERENCES bike_types(id),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),

  -- Rental status flow: pending_waiver -> pending_payment -> reserved -> checked_out -> returned
  status TEXT NOT NULL DEFAULT 'pending_waiver' CHECK (status IN (
    'pending_waiver', 'pending_payment', 'reserved', 'checked_out', 'returned', 'cancelled'
  )),

  -- Waiver tracking
  waiver_signed_at TIMESTAMPTZ,
  waiver_document_id UUID REFERENCES documents(id),

  -- Payment tracking
  payment_transaction_id TEXT, -- Givebutter transaction ID
  deposit_paid BOOLEAN DEFAULT false,
  deposit_amount DECIMAL(10,2),

  -- Checkout/return tracking
  checked_out_at TIMESTAMPTZ,
  checked_out_by UUID REFERENCES profiles(id), -- Admin who did checkout
  returned_at TIMESTAMPTZ,
  returned_to UUID REFERENCES profiles(id), -- Admin who received return

  -- Deposit resolution
  deposit_status TEXT CHECK (deposit_status IN ('pending', 'refunded', 'forfeited')),
  damage_notes TEXT,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS Policies
ALTER TABLE bike_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE bike_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE bike_rentals ENABLE ROW LEVEL SECURITY;

-- Bike types: visible to all authenticated
DROP POLICY IF EXISTS "Bike types visible to authenticated" ON bike_types;
CREATE POLICY "Bike types visible to authenticated"
  ON bike_types
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage bike types" ON bike_types;
CREATE POLICY "Admins can manage bike types"
  ON bike_types
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Bike inventory: visible to admins, read-only for members
DROP POLICY IF EXISTS "Bike inventory visible to admins" ON bike_inventory;
CREATE POLICY "Bike inventory visible to admins"
  ON bike_inventory
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "Members can see available bikes" ON bike_inventory;
CREATE POLICY "Members can see available bikes"
  ON bike_inventory
  FOR SELECT
  TO authenticated
  USING (status = 'available');

-- Bike rentals: users see own, admins see all
DROP POLICY IF EXISTS "Users can view own rentals" ON bike_rentals;
CREATE POLICY "Users can view own rentals"
  ON bike_rentals
  FOR SELECT
  TO authenticated
  USING (member_id = auth.uid());

DROP POLICY IF EXISTS "Users can create own rentals" ON bike_rentals;
CREATE POLICY "Users can create own rentals"
  ON bike_rentals
  FOR INSERT
  TO authenticated
  WITH CHECK (member_id = auth.uid());

DROP POLICY IF EXISTS "Admins can manage all rentals" ON bike_rentals;
CREATE POLICY "Admins can manage all rentals"
  ON bike_rentals
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Indexes
CREATE INDEX IF NOT EXISTS idx_bike_inventory_status ON bike_inventory(status);
CREATE INDEX IF NOT EXISTS idx_bike_inventory_type ON bike_inventory(type_id);
CREATE INDEX IF NOT EXISTS idx_bike_rentals_member ON bike_rentals(member_id);
CREATE INDEX IF NOT EXISTS idx_bike_rentals_year ON bike_rentals(year);
CREATE INDEX IF NOT EXISTS idx_bike_rentals_status ON bike_rentals(status);

-- Comments
COMMENT ON TABLE bike_types IS 'Types of bikes available for rental (Standard, Trike, E-bike)';
COMMENT ON TABLE bike_inventory IS 'Individual bikes in the fleet with unique IDs';
COMMENT ON TABLE bike_rentals IS 'Rental records tracking waiver, payment, checkout, and return';
