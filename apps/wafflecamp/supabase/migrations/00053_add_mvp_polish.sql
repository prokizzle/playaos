-- Migration: MVP Polish & Edge Cases
-- Phase 7: Addresses specific operational edge cases from 2025 Waffle Camp Ops logs

-- ============================================================================
-- 1. INVENTORY POLISH: Condition tracking, load order, and usage categories
-- ============================================================================

-- Condition status for tracking item state (functional, broken, etc.)
CREATE TYPE inventory_condition AS ENUM (
  'functional',
  'needs_repair',
  'inaccurate',
  'broken'
);

-- Usage category to distinguish special-purpose items (e.g., "bribes" for infrastructure)
CREATE TYPE inventory_usage_category AS ENUM (
  'general',
  'external_gifts',  -- "Japanese whiskey for pump and water trucks"
  'medical',
  'restricted',
  'consumable'
);

-- Add condition and load order tracking to inventory
ALTER TABLE inventory_items
ADD COLUMN IF NOT EXISTS condition_status inventory_condition DEFAULT 'functional',
ADD COLUMN IF NOT EXISTS packing_priority INTEGER DEFAULT 50,  -- Lower = load first, 100 = load last
ADD COLUMN IF NOT EXISTS load_last BOOLEAN DEFAULT false,      -- Flag for items that must be accessible
ADD COLUMN IF NOT EXISTS usage_category inventory_usage_category DEFAULT 'general';

-- Update shopping list view to include condition
CREATE OR REPLACE VIEW inventory_shopping_list AS
SELECT
  id,
  name,
  category,
  quantity_on_hand,
  quantity_needed,
  quantity_needed - quantity_on_hand as quantity_to_buy,
  unit_cost,
  (quantity_needed - quantity_on_hand) * COALESCE(unit_cost, 0) as estimated_cost,
  purchase_url,
  notes,
  condition_status
FROM inventory_items
WHERE need_to_purchase = TRUE
  AND quantity_needed > quantity_on_hand
  AND condition_status != 'broken'
ORDER BY category, name;

-- View for container manifest with load order
CREATE OR REPLACE VIEW container_manifest AS
SELECT
  id,
  name,
  location,
  quantity_on_hand,
  condition_status,
  packing_priority,
  load_last,
  usage_category,
  CASE
    WHEN load_last = true THEN 'LOAD LAST - Keep Accessible'
    WHEN packing_priority < 25 THEN 'Load First'
    WHEN packing_priority < 75 THEN 'Normal'
    ELSE 'Load Near End'
  END as load_instruction
FROM inventory_items
WHERE year = EXTRACT(YEAR FROM CURRENT_DATE)
  AND location != 'unknown'
ORDER BY location, packing_priority, name;

COMMENT ON COLUMN inventory_items.condition_status IS 'Track item condition: functional, needs_repair, inaccurate, broken';
COMMENT ON COLUMN inventory_items.packing_priority IS 'Load order priority (1-100). Lower = load first, 100 = load last';
COMMENT ON COLUMN inventory_items.load_last IS 'Flag items that must remain accessible (e.g., 16ft sign)';
COMMENT ON COLUMN inventory_items.usage_category IS 'Special usage: external_gifts for infrastructure bribes, etc.';

-- ============================================================================
-- 2. BUILD/STRIKE POLISH: Manpower requirements and safety dependencies
-- ============================================================================

-- Add minimum people required for "mob" tasks
ALTER TABLE tasks
ADD COLUMN IF NOT EXISTS min_people_required INTEGER DEFAULT 1,
ADD COLUMN IF NOT EXISTS is_safety_critical BOOLEAN DEFAULT false;

-- View for tasks requiring coordination (more than 4 people)
CREATE OR REPLACE VIEW mob_required_tasks AS
SELECT
  t.*,
  p.name as assignee_name,
  CASE
    WHEN min_people_required >= 8 THEN 'Full Camp Rally'
    WHEN min_people_required >= 4 THEN 'Mob Required'
    ELSE 'Standard'
  END as coordination_level
FROM tasks t
LEFT JOIN profiles p ON p.id = t.assignee_id
WHERE t.min_people_required > 1
  AND t.status NOT IN ('completed', 'cancelled')
  AND t.year = EXTRACT(YEAR FROM CURRENT_DATE)
ORDER BY t.min_people_required DESC, t.priority DESC;

-- Function to check if task dependencies are met (for safety-critical sequencing)
CREATE OR REPLACE FUNCTION check_task_dependencies(task_id UUID)
RETURNS TABLE (
  dependency_id UUID,
  dependency_title TEXT,
  dependency_status task_status,
  is_blocking BOOLEAN
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    dep.id,
    dep.title,
    dep.status,
    (dep.status != 'completed')::BOOLEAN as is_blocking
  FROM tasks t
  CROSS JOIN LATERAL unnest(t.dependencies) as dep_id
  JOIN tasks dep ON dep.id = dep_id
  WHERE t.id = task_id;
END;
$$ LANGUAGE plpgsql;

COMMENT ON COLUMN tasks.min_people_required IS 'Minimum people needed. Tasks >4 flagged as "Mob Required"';
COMMENT ON COLUMN tasks.is_safety_critical IS 'Safety-critical tasks (e.g., work lights) with stricter dependency enforcement';

-- ============================================================================
-- 3. TRANSPORT POLISH: Transport mode for trash quotas, will-call caravans
-- ============================================================================

-- Transport mode for members
CREATE TYPE transport_mode AS ENUM (
  'personal_vehicle',
  'rv',
  'burner_bus',
  'rideshare',
  'other'
);

-- Add transport mode to profiles
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS transport_mode transport_mode,
ADD COLUMN IF NOT EXISTS has_will_call_ticket BOOLEAN DEFAULT false;

-- Add will-call stop flag to rideshare offers
ALTER TABLE rideshare_offers
ADD COLUMN IF NOT EXISTS will_call_stop BOOLEAN DEFAULT false;

-- Function to calculate trash bag quota based on transport mode
CREATE OR REPLACE FUNCTION calculate_trash_quota(user_id UUID)
RETURNS INTEGER AS $$
DECLARE
  mode transport_mode;
BEGIN
  SELECT transport_mode INTO mode
  FROM profiles
  WHERE id = user_id;

  -- RV/personal vehicle = 2 bags, Burner Bus = 1 bag
  RETURN CASE
    WHEN mode IN ('rv', 'personal_vehicle') THEN 2
    WHEN mode = 'burner_bus' THEN 1
    ELSE 2  -- Default to 2 for safety
  END;
END;
$$ LANGUAGE plpgsql;

-- View for will-call ride matching
CREATE OR REPLACE VIEW will_call_rides AS
SELECT
  ro.id as offer_id,
  ro.departure_city,
  ro.departure_date,
  ro.departure_time,
  ro.seats_available,
  d.name as driver_name,
  ro.will_call_stop
FROM rideshare_offers ro
JOIN profiles d ON d.id = ro.driver_id
WHERE ro.will_call_stop = true
  AND ro.is_active = true
  AND ro.year = EXTRACT(YEAR FROM CURRENT_DATE)
ORDER BY ro.departure_date, ro.departure_time;

COMMENT ON COLUMN profiles.transport_mode IS 'How member is arriving: personal_vehicle, rv, burner_bus, rideshare';
COMMENT ON COLUMN profiles.has_will_call_ticket IS 'Member needs to pick up ticket at will-call';
COMMENT ON COLUMN rideshare_offers.will_call_stop IS 'Driver is willing to stop at will-call for ticket pickup';

-- ============================================================================
-- 4. KITCHEN POLISH: Per-capita multipliers for ingredient scaling
-- ============================================================================

-- Add per-capita multiplier to menu items for dynamic scaling
ALTER TABLE menu_items
ADD COLUMN IF NOT EXISTS per_capita_quantity DECIMAL(8,3);

-- Update ingredient aggregator view to use multipliers
CREATE OR REPLACE VIEW kitchen_ingredient_needs AS
SELECT
  m.name as menu_item,
  m.meal_type,
  m.date,
  h.total_present as headcount,
  m.per_capita_quantity,
  CEILING(h.total_present * COALESCE(m.per_capita_quantity, 1)) as quantity_needed,
  m.description
FROM menu_items m
LEFT JOIN daily_headcount h ON h.date_value = m.date
WHERE m.year = EXTRACT(YEAR FROM CURRENT_DATE)
ORDER BY m.date, m.meal_type;

COMMENT ON COLUMN menu_items.per_capita_quantity IS 'Quantity per person (e.g., 1.8 eggs per person for breakfast)';

-- ============================================================================
-- 5. SAP/TICKET POLISH: Burner Bus exemption for early arrival passes
-- ============================================================================

-- Function to calculate SAP needs with Burner Bus exemption
CREATE OR REPLACE FUNCTION calculate_sap_needs()
RETURNS TABLE (
  user_id UUID,
  name TEXT,
  arrival_date DATE,
  transport_mode transport_mode,
  needs_sap BOOLEAN,
  exemption_reason TEXT
) AS $$
DECLARE
  gate_open_date DATE;
BEGIN
  -- Get gate open date from important_dates table
  SELECT date_value INTO gate_open_date
  FROM important_dates
  WHERE name ILIKE '%gate%open%'
    AND year = EXTRACT(YEAR FROM CURRENT_DATE)
  LIMIT 1;

  -- Default to Aug 25 if not set
  IF gate_open_date IS NULL THEN
    gate_open_date := (EXTRACT(YEAR FROM CURRENT_DATE) || '-08-25')::DATE;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    p.arrival_date,
    p.transport_mode,
    -- Burner Bus arrivals don't need SAP even if arriving early
    (p.arrival_date < gate_open_date AND p.transport_mode != 'burner_bus')::BOOLEAN as needs_sap,
    CASE
      WHEN p.arrival_date >= gate_open_date THEN 'Arriving after gate open'
      WHEN p.transport_mode = 'burner_bus' THEN 'Burner Bus exempt from SAP'
      ELSE NULL
    END as exemption_reason
  FROM profiles p
  WHERE p.status IN ('active', 'approved')
    AND p.is_attending_this_year = true
    AND p.arrival_date IS NOT NULL
  ORDER BY p.arrival_date;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION calculate_sap_needs() IS 'Calculate SAP requirements with Burner Bus exemption';

-- ============================================================================
-- 6. WAFFOLYMPICS POLISH: L''eggo My Ego ceremony entries
-- ============================================================================

-- Table for anonymous ego entries
CREATE TABLE IF NOT EXISTS waffolympics_ego_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  content TEXT NOT NULL,  -- The ego text to burn
  submitted_by UUID REFERENCES profiles(id) ON DELETE SET NULL,  -- Nullable for anonymity
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS for ego entries
ALTER TABLE waffolympics_ego_entries ENABLE ROW LEVEL SECURITY;

-- Members can submit entries
DROP POLICY IF EXISTS "Members can submit ego entries" ON waffolympics_ego_entries;
CREATE POLICY "Members can submit ego entries"
  ON waffolympics_ego_entries
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('member', 'admin')
    )
  );

-- Only admins can view entries (for printing)
DROP POLICY IF EXISTS "Admins can view ego entries" ON waffolympics_ego_entries;
CREATE POLICY "Admins can view ego entries"
  ON waffolympics_ego_entries
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Admins can delete entries (after printing)
DROP POLICY IF EXISTS "Admins can delete ego entries" ON waffolympics_ego_entries;
CREATE POLICY "Admins can delete ego entries"
  ON waffolympics_ego_entries
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE INDEX IF NOT EXISTS idx_ego_entries_year ON waffolympics_ego_entries(year);

COMMENT ON TABLE waffolympics_ego_entries IS 'Anonymous ego entries for L''eggo My Ego ceremony - printed and burned at temple';

-- ============================================================================
-- 7. BIKE POLISH: Ownership type for personal storage vs rental fleet
-- ============================================================================

-- Ownership type for bikes
CREATE TYPE bike_ownership AS ENUM (
  'camp_owned',      -- Part of rental fleet
  'member_stored'    -- Personal bike stored by camp
);

-- Add ownership type to bike inventory
ALTER TABLE bike_inventory
ADD COLUMN IF NOT EXISTS ownership_type bike_ownership DEFAULT 'camp_owned',
ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES profiles(id);  -- For member_stored bikes

-- Update view to exclude member-stored bikes from rental count
CREATE OR REPLACE VIEW bike_fleet_availability AS
SELECT
  bt.id as type_id,
  bt.name as type_name,
  bt.daily_rate,
  bt.deposit_amount,
  COUNT(bi.id) FILTER (WHERE bi.status = 'available' AND bi.ownership_type = 'camp_owned') as available_count,
  COUNT(bi.id) FILTER (WHERE bi.ownership_type = 'camp_owned') as fleet_count,
  COUNT(bi.id) FILTER (WHERE bi.ownership_type = 'member_stored') as member_stored_count
FROM bike_types bt
LEFT JOIN bike_inventory bi ON bi.type_id = bt.id
WHERE bt.is_active = true
GROUP BY bt.id, bt.name, bt.daily_rate, bt.deposit_amount;

-- View for member-stored bikes (for container unload tasks)
CREATE OR REPLACE VIEW member_stored_bikes AS
SELECT
  bi.id,
  bi.bike_id,
  bt.name as bike_type,
  p.name as owner_name,
  bi.notes
FROM bike_inventory bi
JOIN bike_types bt ON bt.id = bi.type_id
LEFT JOIN profiles p ON p.id = bi.owner_id
WHERE bi.ownership_type = 'member_stored'
ORDER BY p.name, bi.bike_id;

COMMENT ON COLUMN bike_inventory.ownership_type IS 'camp_owned = rental fleet, member_stored = personal bikes stored by camp';
COMMENT ON COLUMN bike_inventory.owner_id IS 'Owner profile for member_stored bikes';

-- ============================================================================
-- Indexes for new fields
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_inventory_condition ON inventory_items(condition_status);
CREATE INDEX IF NOT EXISTS idx_inventory_load_order ON inventory_items(location, packing_priority);
CREATE INDEX IF NOT EXISTS idx_tasks_min_people ON tasks(min_people_required) WHERE min_people_required > 1;
CREATE INDEX IF NOT EXISTS idx_profiles_transport ON profiles(transport_mode);
CREATE INDEX IF NOT EXISTS idx_rideshare_will_call ON rideshare_offers(will_call_stop) WHERE will_call_stop = true;
CREATE INDEX IF NOT EXISTS idx_bike_ownership ON bike_inventory(ownership_type);
