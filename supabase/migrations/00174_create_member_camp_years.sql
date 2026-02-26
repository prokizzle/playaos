-- WAFW-102: Create member_camp_years table
-- Moves ~30 year-scoped columns from profiles to a per-year join table.
-- Append-only history: one row per member per camp year.

-- 1. Create table
CREATE TABLE member_camp_years (
  id      UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID    NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  year    INTEGER NOT NULL,

  -- attendance
  is_build_week  BOOLEAN,
  is_strike      BOOLEAN,

  -- travel: arrival
  arrival_date             DATE,
  arrival_time             TEXT,
  build_arrival_date       DATE,
  transport_mode           transport_mode,
  burner_bus_arrival_date  DATE,
  burner_bus_arrival_time  TIME,
  burner_air_arrival_date  DATE,
  burner_air_arrival_time  TIME,
  private_plane_arrival_date  DATE,
  private_plane_arrival_time  TIME,

  -- travel: departure
  departure_date              DATE,
  departure_time              TEXT,
  departure_transport_mode    transport_mode,
  burner_bus_departure_date   DATE,
  burner_bus_departure_time   TIME,
  burner_air_departure_date   DATE,
  burner_air_departure_time   TIME,
  private_plane_departure_date DATE,
  private_plane_departure_time TIME,

  -- tickets
  ticket_status              ticket_status,
  ticket_confirmation_number TEXT,
  ticket_notes               TEXT,
  has_will_call_ticket       BOOLEAN,

  -- preferences
  wants_bike_rental        BOOLEAN,
  bike_type_preference     TEXT,
  cook_or_clean_preference TEXT,
  container_service        TEXT,
  container_item_count     INTEGER,
  container_shipping_notes TEXT,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, year)
);

-- Indexes
CREATE INDEX idx_member_camp_years_user ON member_camp_years(user_id);
CREATE INDEX idx_member_camp_years_year ON member_camp_years(year);
CREATE INDEX idx_member_camp_years_ticket ON member_camp_years(ticket_status) WHERE ticket_status IS NOT NULL;

-- RLS
ALTER TABLE member_camp_years ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view own camp years"
  ON member_camp_years FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Members can update own current year"
  ON member_camp_years FOR UPDATE TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Members can insert own camp year"
  ON member_camp_years FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admins can manage all camp years"
  ON member_camp_years FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 2. Backfill historical attendance from years_attended array
INSERT INTO member_camp_years (user_id, year)
SELECT p.id, unnest(p.years_attended)
FROM profiles p
WHERE p.years_attended IS NOT NULL
  AND array_length(p.years_attended, 1) > 0
ON CONFLICT (user_id, year) DO NOTHING;

-- 3. Save current profile data as 2025 rows
INSERT INTO member_camp_years (
  user_id, year,
  is_build_week, is_strike,
  arrival_date, arrival_time, build_arrival_date,
  transport_mode,
  burner_bus_arrival_date, burner_bus_arrival_time,
  burner_air_arrival_date, burner_air_arrival_time,
  burner_air_departure_date, burner_air_departure_time,
  private_plane_arrival_date, private_plane_arrival_time,
  private_plane_departure_date, private_plane_departure_time,
  departure_date, departure_time, departure_transport_mode,
  burner_bus_departure_date, burner_bus_departure_time,
  ticket_status, ticket_confirmation_number, ticket_notes, has_will_call_ticket,
  wants_bike_rental, bike_type_preference, cook_or_clean_preference,
  container_service, container_item_count, container_shipping_notes
)
SELECT
  id, 2025,
  is_build_week, is_strike,
  arrival_date, arrival_time, build_arrival_date,
  transport_mode,
  burner_bus_arrival_date, burner_bus_arrival_time,
  burner_air_arrival_date, burner_air_arrival_time,
  burner_air_departure_date, burner_air_departure_time,
  private_plane_arrival_date, private_plane_arrival_time,
  private_plane_departure_date, private_plane_departure_time,
  departure_date, departure_time, departure_transport_mode,
  burner_bus_departure_date, burner_bus_departure_time,
  ticket_status, ticket_confirmation_number, ticket_notes, has_will_call_ticket,
  wants_bike_rental, bike_type_preference, cook_or_clean_preference,
  container_service, container_item_count, container_shipping_notes
FROM profiles
ON CONFLICT (user_id, year) DO UPDATE SET
  is_build_week = EXCLUDED.is_build_week,
  is_strike = EXCLUDED.is_strike,
  arrival_date = EXCLUDED.arrival_date,
  arrival_time = EXCLUDED.arrival_time,
  build_arrival_date = EXCLUDED.build_arrival_date,
  transport_mode = EXCLUDED.transport_mode,
  burner_bus_arrival_date = EXCLUDED.burner_bus_arrival_date,
  burner_bus_arrival_time = EXCLUDED.burner_bus_arrival_time,
  burner_air_arrival_date = EXCLUDED.burner_air_arrival_date,
  burner_air_arrival_time = EXCLUDED.burner_air_arrival_time,
  burner_air_departure_date = EXCLUDED.burner_air_departure_date,
  burner_air_departure_time = EXCLUDED.burner_air_departure_time,
  private_plane_arrival_date = EXCLUDED.private_plane_arrival_date,
  private_plane_arrival_time = EXCLUDED.private_plane_arrival_time,
  private_plane_departure_date = EXCLUDED.private_plane_departure_date,
  private_plane_departure_time = EXCLUDED.private_plane_departure_time,
  departure_date = EXCLUDED.departure_date,
  departure_time = EXCLUDED.departure_time,
  departure_transport_mode = EXCLUDED.departure_transport_mode,
  burner_bus_departure_date = EXCLUDED.burner_bus_departure_date,
  burner_bus_departure_time = EXCLUDED.burner_bus_departure_time,
  ticket_status = EXCLUDED.ticket_status,
  ticket_confirmation_number = EXCLUDED.ticket_confirmation_number,
  ticket_notes = EXCLUDED.ticket_notes,
  has_will_call_ticket = EXCLUDED.has_will_call_ticket,
  wants_bike_rental = EXCLUDED.wants_bike_rental,
  bike_type_preference = EXCLUDED.bike_type_preference,
  cook_or_clean_preference = EXCLUDED.cook_or_clean_preference,
  container_service = EXCLUDED.container_service,
  container_item_count = EXCLUDED.container_item_count,
  container_shipping_notes = EXCLUDED.container_shipping_notes;

-- 4. Drop all dependent views and policies BEFORE dropping columns
-- kitchen_ingredient_needs depends on daily_headcount, so drop it first
DROP VIEW IF EXISTS kitchen_ingredient_needs;
DROP VIEW IF EXISTS daily_headcount;
DROP VIEW IF EXISTS build_week_headcount;
DROP VIEW IF EXISTS strike_crew_headcount;
DROP VIEW IF EXISTS tshirt_size_totals;
DROP VIEW IF EXISTS shift_eligibility_pool;
DROP VIEW IF EXISTS liability_alerts;
DROP VIEW IF EXISTS shift_gap_members;
DROP VIEW IF EXISTS kitchen_allergy_alerts;
DROP VIEW IF EXISTS ticket_gaps;
DROP VIEW IF EXISTS user_shift_eligibility;

-- Drop RLS policies that reference profiles.ticket_status
DROP POLICY IF EXISTS "Rideshare offers visible to ticket holders" ON rideshare_offers;
DROP POLICY IF EXISTS "Rideshare requests visible to ticket holders" ON rideshare_requests;

-- 5. Drop year-scoped columns from profiles
ALTER TABLE profiles
  DROP COLUMN IF EXISTS is_attending_this_year,
  DROP COLUMN IF EXISTS is_build_week,
  DROP COLUMN IF EXISTS is_strike,
  DROP COLUMN IF EXISTS arrival_date,
  DROP COLUMN IF EXISTS arrival_time,
  DROP COLUMN IF EXISTS build_arrival_date,
  DROP COLUMN IF EXISTS transport_mode,
  DROP COLUMN IF EXISTS burner_bus_arrival_date,
  DROP COLUMN IF EXISTS burner_bus_arrival_time,
  DROP COLUMN IF EXISTS burner_air_arrival_date,
  DROP COLUMN IF EXISTS burner_air_arrival_time,
  DROP COLUMN IF EXISTS burner_air_departure_date,
  DROP COLUMN IF EXISTS burner_air_departure_time,
  DROP COLUMN IF EXISTS private_plane_arrival_date,
  DROP COLUMN IF EXISTS private_plane_arrival_time,
  DROP COLUMN IF EXISTS private_plane_departure_date,
  DROP COLUMN IF EXISTS private_plane_departure_time,
  DROP COLUMN IF EXISTS departure_date,
  DROP COLUMN IF EXISTS departure_time,
  DROP COLUMN IF EXISTS departure_transport_mode,
  DROP COLUMN IF EXISTS burner_bus_departure_date,
  DROP COLUMN IF EXISTS burner_bus_departure_time,
  DROP COLUMN IF EXISTS ticket_status,
  DROP COLUMN IF EXISTS ticket_confirmation_number,
  DROP COLUMN IF EXISTS ticket_notes,
  DROP COLUMN IF EXISTS has_will_call_ticket,
  DROP COLUMN IF EXISTS wants_bike_rental,
  DROP COLUMN IF EXISTS bike_type_preference,
  DROP COLUMN IF EXISTS cook_or_clean_preference,
  DROP COLUMN IF EXISTS container_service,
  DROP COLUMN IF EXISTS container_item_count,
  DROP COLUMN IF EXISTS container_shipping_notes,
  DROP COLUMN IF EXISTS years_attended;

-- 6. Create convenience view (after columns dropped to avoid p.* conflicts)
CREATE VIEW member_current_year AS
SELECT
  p.*,
  cy.year AS camp_year,
  cy.is_build_week, cy.is_strike,
  cy.arrival_date, cy.arrival_time, cy.build_arrival_date,
  cy.transport_mode,
  cy.burner_bus_arrival_date, cy.burner_bus_arrival_time,
  cy.burner_air_arrival_date, cy.burner_air_arrival_time,
  cy.private_plane_arrival_date, cy.private_plane_arrival_time,
  cy.departure_date, cy.departure_time, cy.departure_transport_mode,
  cy.burner_bus_departure_date, cy.burner_bus_departure_time,
  cy.burner_air_departure_date, cy.burner_air_departure_time,
  cy.private_plane_departure_date, cy.private_plane_departure_time,
  cy.ticket_status, cy.ticket_confirmation_number, cy.ticket_notes, cy.has_will_call_ticket,
  cy.wants_bike_rental, cy.bike_type_preference, cy.cook_or_clean_preference,
  cy.container_service, cy.container_item_count, cy.container_shipping_notes,
  (cy.id IS NOT NULL) AS is_attending_this_year
FROM profiles p
LEFT JOIN member_camp_years cy
  ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE);

-- 7. Recreate dependent views using member_camp_years join

-- ticket_gaps: join member_camp_years for ticket_status
CREATE VIEW ticket_gaps AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  cy.ticket_status,
  p.status AS member_status,
  a.status AS application_status
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
LEFT JOIN applications a ON a.user_id = p.id
  AND a.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE (cy.ticket_status = 'need_ticket' OR cy.ticket_status IS NULL)
  AND (p.status = 'active' OR a.status = 'approved')
ORDER BY p.name;

-- daily_headcount: join member_camp_years for arrival/departure dates
CREATE VIEW daily_headcount AS
SELECT
  d.date_value,
  count(DISTINCT p.id) AS total_present,
  count(DISTINCT CASE WHEN 'vegan' = ANY(p.dietary_restrictions) THEN p.id END) AS vegans,
  count(DISTINCT CASE WHEN 'vegetarian' = ANY(p.dietary_restrictions) THEN p.id END) AS vegetarians,
  count(DISTINCT CASE WHEN 'gluten-free' = ANY(p.dietary_restrictions) THEN p.id END) AS gluten_free,
  count(DISTINCT CASE WHEN 'dairy-free' = ANY(p.dietary_restrictions) THEN p.id END) AS dairy_free,
  count(DISTINCT CASE WHEN 'nut-allergy' = ANY(p.dietary_restrictions) THEN p.id END) AS nut_allergies
FROM (SELECT generate_series('2025-08-20'::date, '2025-09-08'::date, '1 day'::interval)::date AS date_value) d
CROSS JOIN profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND (cy.arrival_date IS NULL OR cy.arrival_date <= d.date_value)
  AND (cy.departure_date IS NULL OR cy.departure_date >= d.date_value)
GROUP BY d.date_value
ORDER BY d.date_value;

-- kitchen_ingredient_needs: depends on daily_headcount (no column changes needed, just recreate)
CREATE VIEW kitchen_ingredient_needs AS
SELECT
  m.name AS menu_item,
  m.meal_type,
  m.date,
  h.total_present AS headcount,
  m.per_capita_quantity,
  ceiling(h.total_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed,
  m.description
FROM menu_items m
LEFT JOIN daily_headcount h ON h.date_value = m.date
WHERE m.year::numeric = EXTRACT(YEAR FROM CURRENT_DATE)
ORDER BY m.date, m.meal_type;

-- build_week_headcount: join member_camp_years for is_build_week, build_arrival_date, arrival_date
CREATE VIEW build_week_headcount AS
SELECT
  count(DISTINCT p.id) AS sap_count,
  count(DISTINCT CASE WHEN cy.is_build_week = true THEN p.id END) AS confirmed_build_week,
  count(DISTINCT CASE WHEN cy.build_arrival_date IS NOT NULL THEN p.id END) AS has_build_arrival
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND (cy.is_build_week = true OR cy.arrival_date < '2025-08-25'::date);

-- strike_crew_headcount: join member_camp_years for is_strike, departure_date
CREATE VIEW strike_crew_headcount AS
SELECT count(DISTINCT p.id) AS strike_crew_count
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND (cy.is_strike = true OR cy.departure_date > '2025-09-01'::date);

-- tshirt_size_totals: join member_camp_years to confirm attending
CREATE VIEW tshirt_size_totals AS
SELECT
  COALESCE(p.tshirt_size, 'Not specified') AS size,
  count(*) AS count
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
GROUP BY p.tshirt_size
ORDER BY
  CASE p.tshirt_size
    WHEN 'XS' THEN 1
    WHEN 'S' THEN 2
    WHEN 'M' THEN 3
    WHEN 'L' THEN 4
    WHEN 'XL' THEN 5
    WHEN '2XL' THEN 6
    WHEN '3XL' THEN 7
    ELSE 8
  END;

-- shift_eligibility_pool: join member_camp_years for arrival/departure dates
CREATE VIEW shift_eligibility_pool AS
SELECT
  s.id AS shift_id,
  s.shift_date,
  st.name AS shift_type,
  p.id AS profile_id,
  p.name AS member_name,
  CASE
    WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false
    WHEN s.shift_date >= cy.arrival_date AND s.shift_date <= cy.departure_date THEN true
    ELSE false
  END AS is_eligible
FROM shifts s
JOIN shift_types st ON s.shift_type_id = st.id
CROSS JOIN profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
ORDER BY s.shift_date, st.name, p.name;

-- liability_alerts: join member_camp_years for arrival_date
CREATE VIEW liability_alerts AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.phone,
  cy.arrival_date,
  (cy.arrival_date - CURRENT_DATE) AS days_until_arrival,
  CASE
    WHEN cy.arrival_date = CURRENT_DATE THEN 'arriving_today'
    WHEN cy.arrival_date = (CURRENT_DATE + 1) THEN 'arriving_tomorrow'
    ELSE 'arriving_soon'
  END AS urgency,
  COALESCE((
    SELECT array_agg(d.name ORDER BY d.name)
    FROM documents d
    WHERE d.document_type = 'required'
      AND d.is_active = true
      AND d.year::numeric = EXTRACT(YEAR FROM CURRENT_DATE)
      AND NOT EXISTS (
        SELECT 1 FROM document_signatures ds
        WHERE ds.document_id = d.id AND ds.user_id = p.id
      )
  ), ARRAY[]::text[]) AS unsigned_documents
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND cy.arrival_date IS NOT NULL
  AND cy.arrival_date <= (CURRENT_DATE + '2 days'::interval)
  AND cy.arrival_date >= CURRENT_DATE
  AND EXISTS (
    SELECT 1 FROM documents d
    WHERE d.document_type = 'required'
      AND d.is_active = true
      AND d.year::numeric = EXTRACT(YEAR FROM CURRENT_DATE)
      AND NOT EXISTS (
        SELECT 1 FROM document_signatures ds
        WHERE ds.document_id = d.id AND ds.user_id = p.id
      )
  )
ORDER BY cy.arrival_date, p.name;

-- shift_gap_members: join member_camp_years for arrival/departure dates
CREATE VIEW shift_gap_members AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.phone,
  cy.arrival_date,
  cy.departure_date,
  (cy.departure_date - cy.arrival_date) AS days_attending,
  (SELECT count(*) FROM shift_signups ss WHERE ss.user_id = p.id AND ss.status <> 'cancelled') AS shift_count
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND p.status = 'active'
  AND cy.arrival_date IS NOT NULL
  AND cy.departure_date IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM shift_signups ss
    WHERE ss.user_id = p.id AND ss.status <> 'cancelled'
  )
ORDER BY p.name;

-- kitchen_allergy_alerts: join member_camp_years for arrival_date
CREATE VIEW kitchen_allergy_alerts AS
SELECT
  cy.arrival_date AS date,
  EXTRACT(YEAR FROM cy.arrival_date) AS year,
  array_agg(DISTINCT restriction.restriction) FILTER (WHERE restriction.restriction IS NOT NULL) AS dietary_restrictions,
  count(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) AS epipen_count,
  count(DISTINCT p.id) AS total_with_restrictions
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
CROSS JOIN LATERAL unnest(p.dietary_restrictions) restriction(restriction)
WHERE cy.arrival_date IS NOT NULL
  AND p.dietary_restrictions IS NOT NULL
  AND array_length(p.dietary_restrictions, 1) > 0
GROUP BY cy.arrival_date, EXTRACT(YEAR FROM cy.arrival_date);

-- user_shift_eligibility: join member_camp_years for arrival/departure dates, is_build_week
CREATE VIEW user_shift_eligibility AS
SELECT
  p.id AS user_id,
  s.id AS shift_id,
  s.shift_date,
  CASE
    WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false
    WHEN s.shift_date >= cy.arrival_date AND s.shift_date <= cy.departure_date THEN true
    ELSE false
  END AS is_eligible,
  CASE
    WHEN cy.is_build_week = true AND s.shift_date < '2026-08-25'::date THEN true
    ELSE false
  END AS is_build_week_shift
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
CROSS JOIN shifts s
WHERE p.status = 'active';

-- 8. Recreate rideshare RLS policies using member_camp_years for ticket_status
CREATE POLICY "Rideshare offers visible to ticket holders"
  ON rideshare_offers FOR SELECT TO authenticated
  USING (
    (EXISTS (
      SELECT 1 FROM member_camp_years cy
      WHERE cy.user_id = auth.uid()
        AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)::int
        AND cy.ticket_status = 'have_ticket'
    ))
    OR driver_id = auth.uid()
  );

CREATE POLICY "Rideshare requests visible to ticket holders"
  ON rideshare_requests FOR SELECT TO authenticated
  USING (
    (EXISTS (
      SELECT 1 FROM member_camp_years cy
      WHERE cy.user_id = auth.uid()
        AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)::int
        AND cy.ticket_status = 'have_ticket'
    ))
    OR passenger_id = auth.uid()
  );

-- 9. Update rollover_year() — remove profile field resets
CREATE OR REPLACE FUNCTION rollover_year(from_year INT, to_year INT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  from_status TEXT;
BEGIN
  SELECT status INTO from_status FROM camp_years WHERE year = from_year;
  IF from_status IS NULL THEN
    RAISE EXCEPTION 'Camp year % does not exist', from_year;
  END IF;
  IF from_status <> 'finalized' THEN
    RAISE EXCEPTION 'Camp year % must be finalized before rollover (current status: %)', from_year, from_status;
  END IF;

  INSERT INTO camp_years (year, status, started_at, rolled_from_year)
  VALUES (to_year, 'planning', NOW(), from_year)
  ON CONFLICT (year) DO NOTHING;

  WITH vendor_map AS (
    INSERT INTO vendors (name, contact_name, contact_email, contact_phone, service_type, vendor_type, website, notes, year)
    SELECT name, contact_name, contact_email, contact_phone, service_type, vendor_type, website, notes, to_year
    FROM vendors WHERE year = from_year
    RETURNING id AS new_id, name
  ),
  old_vendors AS (
    SELECT id AS old_id, name, ROW_NUMBER() OVER (ORDER BY id) AS rn FROM vendors WHERE year = from_year
  ),
  new_vendors AS (
    SELECT new_id, name, ROW_NUMBER() OVER (ORDER BY new_id) AS rn FROM vendor_map
  ),
  id_map AS (
    SELECT o.old_id, n.new_id FROM old_vendors o JOIN new_vendors n ON o.rn = n.rn
  )
  INSERT INTO vendor_quotes (vendor_id, year, notes)
  SELECT m.new_id, to_year, vq.notes
  FROM vendor_quotes vq JOIN id_map m ON m.old_id = vq.vendor_id
  WHERE vq.year = from_year;

  INSERT INTO inventory_items (name, description, category, location, quantity_needed, unit_cost, purchase_url, notes, year, quantity_on_hand, need_to_purchase)
  SELECT name, description, category, location, quantity_needed, unit_cost, purchase_url, notes, to_year, 0, FALSE
  FROM inventory_items WHERE year = from_year;

  INSERT INTO discount_codes (code, description, discount_type, discount_value, applies_to, max_uses, is_active, year, current_uses, valid_from, valid_until)
  SELECT code, description, discount_type, discount_value, applies_to, max_uses, is_active, to_year, 0, NULL, NULL
  FROM discount_codes WHERE year = from_year;

  INSERT INTO important_dates (title, description, date, category, is_visible, year, notify_days_before)
  SELECT title, description, (to_year || '-' || TO_CHAR(date, 'MM-DD'))::DATE, category, is_visible, to_year, notify_days_before
  FROM important_dates WHERE year = from_year;

  -- No more profile field resets needed — member_camp_years is append-only.
  -- New year starts with no rows; members create rows when they RSVP.
END;
$$;

-- 9. Drop stale index
DROP INDEX IF EXISTS idx_profiles_ticket_status;

-- 10. Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE member_camp_years;
