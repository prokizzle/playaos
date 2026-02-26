-- Migration: Rideshare & Carpool Board
-- Phase 3: Logistics planning for getting 120 people to Reno and the Playa

-- Rideshare offers from drivers
CREATE TABLE IF NOT EXISTS rideshare_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  departure_city TEXT NOT NULL,
  departure_state TEXT,
  departure_date DATE NOT NULL,
  departure_time TIME,
  destination TEXT NOT NULL DEFAULT 'Black Rock City',
  seats_available INTEGER NOT NULL CHECK (seats_available >= 0),
  seats_total INTEGER NOT NULL CHECK (seats_total > 0),
  cargo_space TEXT, -- 'none', 'small', 'medium', 'large'
  vehicle_description TEXT,
  has_vehicle_pass BOOLEAN DEFAULT false,
  notes TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Rideshare requests from passengers
CREATE TABLE IF NOT EXISTS rideshare_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  passenger_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  pickup_city TEXT NOT NULL,
  pickup_state TEXT,
  preferred_date DATE,
  flexible_dates BOOLEAN DEFAULT true,
  passengers_count INTEGER DEFAULT 1,
  cargo_needs TEXT, -- 'none', 'small', 'medium', 'large'
  notes TEXT,
  is_active BOOLEAN DEFAULT true,
  matched_offer_id UUID REFERENCES rideshare_offers(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Caravans for coordinated arrivals
CREATE TABLE IF NOT EXISTS caravans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  departure_date DATE NOT NULL,
  departure_time TIME,
  meeting_point TEXT,
  notes TEXT,
  created_by UUID REFERENCES profiles(id),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Link vehicles to caravans
CREATE TABLE IF NOT EXISTS caravan_vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  caravan_id UUID NOT NULL REFERENCES caravans(id) ON DELETE CASCADE,
  rideshare_offer_id UUID NOT NULL REFERENCES rideshare_offers(id) ON DELETE CASCADE,
  position INTEGER, -- Order in caravan
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(caravan_id, rideshare_offer_id)
);

-- Track ride confirmations
CREATE TABLE IF NOT EXISTS rideshare_passengers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id UUID NOT NULL REFERENCES rideshare_offers(id) ON DELETE CASCADE,
  passenger_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(offer_id, passenger_id)
);

-- RLS Policies
ALTER TABLE rideshare_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE rideshare_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE caravans ENABLE ROW LEVEL SECURITY;
ALTER TABLE caravan_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE rideshare_passengers ENABLE ROW LEVEL SECURITY;

-- Rideshare offers: visible to ticket holders, editable by owner
DROP POLICY IF EXISTS "Rideshare offers visible to ticket holders" ON rideshare_offers;
CREATE POLICY "Rideshare offers visible to ticket holders"
  ON rideshare_offers
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.ticket_status = 'have_ticket'
    )
    OR driver_id = auth.uid()
  );

DROP POLICY IF EXISTS "Users can manage own rideshare offers" ON rideshare_offers;
CREATE POLICY "Users can manage own rideshare offers"
  ON rideshare_offers
  FOR ALL
  TO authenticated
  USING (driver_id = auth.uid())
  WITH CHECK (driver_id = auth.uid());

-- Rideshare requests: visible to ticket holders
DROP POLICY IF EXISTS "Rideshare requests visible to ticket holders" ON rideshare_requests;
CREATE POLICY "Rideshare requests visible to ticket holders"
  ON rideshare_requests
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.ticket_status = 'have_ticket'
    )
    OR passenger_id = auth.uid()
  );

DROP POLICY IF EXISTS "Users can manage own rideshare requests" ON rideshare_requests;
CREATE POLICY "Users can manage own rideshare requests"
  ON rideshare_requests
  FOR ALL
  TO authenticated
  USING (passenger_id = auth.uid())
  WITH CHECK (passenger_id = auth.uid());

-- Caravans: visible to all authenticated, managed by admins
DROP POLICY IF EXISTS "Caravans visible to authenticated" ON caravans;
CREATE POLICY "Caravans visible to authenticated"
  ON caravans
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage caravans" ON caravans;
CREATE POLICY "Admins can manage caravans"
  ON caravans
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Caravan vehicles: visible to all, managed by admins
DROP POLICY IF EXISTS "Caravan vehicles visible" ON caravan_vehicles;
CREATE POLICY "Caravan vehicles visible"
  ON caravan_vehicles
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage caravan vehicles" ON caravan_vehicles;
CREATE POLICY "Admins can manage caravan vehicles"
  ON caravan_vehicles
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Rideshare passengers: driver and passenger can see
DROP POLICY IF EXISTS "Rideshare passengers policy" ON rideshare_passengers;
CREATE POLICY "Rideshare passengers policy"
  ON rideshare_passengers
  FOR ALL
  TO authenticated
  USING (
    passenger_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM rideshare_offers
      WHERE rideshare_offers.id = offer_id
      AND rideshare_offers.driver_id = auth.uid()
    )
  );

-- Indexes
CREATE INDEX IF NOT EXISTS idx_rideshare_offers_driver ON rideshare_offers(driver_id);
CREATE INDEX IF NOT EXISTS idx_rideshare_offers_year ON rideshare_offers(year);
CREATE INDEX IF NOT EXISTS idx_rideshare_offers_date ON rideshare_offers(departure_date);
CREATE INDEX IF NOT EXISTS idx_rideshare_requests_passenger ON rideshare_requests(passenger_id);
CREATE INDEX IF NOT EXISTS idx_rideshare_requests_year ON rideshare_requests(year);
CREATE INDEX IF NOT EXISTS idx_caravans_year ON caravans(year);
CREATE INDEX IF NOT EXISTS idx_caravan_vehicles_caravan ON caravan_vehicles(caravan_id);
CREATE INDEX IF NOT EXISTS idx_rideshare_passengers_offer ON rideshare_passengers(offer_id);

-- Comments
COMMENT ON TABLE rideshare_offers IS 'Ride offerings from drivers with vehicle passes';
COMMENT ON TABLE rideshare_requests IS 'Ride requests from passengers needing transportation';
COMMENT ON TABLE caravans IS 'Coordinated vehicle groups for shared arrival times';
COMMENT ON TABLE caravan_vehicles IS 'Link vehicles to specific caravans';
COMMENT ON TABLE rideshare_passengers IS 'Track confirmed passengers for each ride';
