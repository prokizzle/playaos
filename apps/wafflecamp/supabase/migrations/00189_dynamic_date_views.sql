-- Replace hardcoded event dates in views with dynamic lookups from important_dates.
-- All views now derive date ranges from the burn_week system date for the current year.

-- kitchen_ingredient_needs depends on daily_headcount, so drop it first
DROP VIEW IF EXISTS kitchen_ingredient_needs;
DROP VIEW IF EXISTS daily_headcount;
DROP VIEW IF EXISTS build_week_headcount;
DROP VIEW IF EXISTS strike_crew_headcount;
DROP VIEW IF EXISTS user_shift_eligibility;

-- daily_headcount: date range is build_week_start (burn - 7 days) through strike_end (burn_end + 3 days)
CREATE VIEW daily_headcount AS
SELECT
  d.date_value,
  count(DISTINCT p.id) AS total_present,
  count(DISTINCT CASE WHEN 'vegan' = ANY(p.dietary_restrictions) THEN p.id END) AS vegans,
  count(DISTINCT CASE WHEN 'vegetarian' = ANY(p.dietary_restrictions) THEN p.id END) AS vegetarians,
  count(DISTINCT CASE WHEN 'gluten-free' = ANY(p.dietary_restrictions) THEN p.id END) AS gluten_free,
  count(DISTINCT CASE WHEN 'dairy-free' = ANY(p.dietary_restrictions) THEN p.id END) AS dairy_free,
  count(DISTINCT CASE WHEN 'nut-allergy' = ANY(p.dietary_restrictions) THEN p.id END) AS nut_allergies
FROM (
  SELECT generate_series(
    (SELECT date - INTERVAL '7 days' FROM important_dates WHERE slug = 'burn_week' AND year = EXTRACT(YEAR FROM CURRENT_DATE))::date,
    (SELECT end_date + INTERVAL '3 days' FROM important_dates WHERE slug = 'burn_week' AND year = EXTRACT(YEAR FROM CURRENT_DATE))::date,
    '1 day'::interval
  )::date AS date_value
) d
CROSS JOIN profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND (cy.arrival_date IS NULL OR cy.arrival_date <= d.date_value)
  AND (cy.departure_date IS NULL OR cy.departure_date >= d.date_value)
GROUP BY d.date_value
ORDER BY d.date_value;

-- kitchen_ingredient_needs: depends on daily_headcount (no hardcoded dates)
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

-- build_week_headcount: arrival before burn_week.date means early arrival
CREATE VIEW build_week_headcount AS
SELECT
  count(DISTINCT p.id) AS sap_count,
  count(DISTINCT CASE WHEN cy.is_build_week = true THEN p.id END) AS confirmed_build_week,
  count(DISTINCT CASE WHEN cy.build_arrival_date IS NOT NULL THEN p.id END) AS has_build_arrival
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND (
    cy.is_build_week = true
    OR cy.arrival_date < (SELECT date FROM important_dates WHERE slug = 'burn_week' AND year = EXTRACT(YEAR FROM CURRENT_DATE))
  );

-- strike_crew_headcount: departure after burn_week.end_date means staying for strike
CREATE VIEW strike_crew_headcount AS
SELECT count(DISTINCT p.id) AS strike_crew_count
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.role IN ('member', 'admin')
  AND (
    cy.is_strike = true
    OR cy.departure_date > (SELECT end_date FROM important_dates WHERE slug = 'burn_week' AND year = EXTRACT(YEAR FROM CURRENT_DATE))
  );

-- user_shift_eligibility: build week shifts are before burn_week.date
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
    WHEN cy.is_build_week = true
      AND s.shift_date < (SELECT date FROM important_dates WHERE slug = 'burn_week' AND year = EXTRACT(YEAR FROM CURRENT_DATE))
    THEN true
    ELSE false
  END AS is_build_week_shift
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
CROSS JOIN shifts s
WHERE p.status = 'active';

-- Update rollover_year() to copy slug, is_system, and end_date when cloning dates
CREATE OR REPLACE FUNCTION rollover_year(from_year INT, to_year INT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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

  -- Clone vendors + vendor_quotes (with ID mapping)
  WITH vendor_map AS (
    INSERT INTO vendors (name, contact_name, contact_email, contact_phone, notes, year, website)
    SELECT name, contact_name, contact_email, contact_phone, notes, to_year, website
    FROM vendors WHERE year = from_year
    RETURNING id, (SELECT v2.id FROM vendors v2 WHERE v2.name = vendors.name AND v2.year = from_year) AS old_id
  )
  INSERT INTO vendor_quotes (vendor_id, item_description, quantity, unit_price, notes, year)
  SELECT vm.id, vq.item_description, vq.quantity, vq.unit_price, vq.notes, to_year
  FROM vendor_quotes vq
  JOIN vendor_map vm ON vm.old_id = vq.vendor_id
  WHERE vq.year = from_year;

  -- Clone inventory_items (reset qty_on_hand to 0)
  INSERT INTO inventory_items (name, category, unit, qty_needed, qty_on_hand, notes, year, is_purchased)
  SELECT name, category, unit, qty_needed, 0, notes, to_year, FALSE
  FROM inventory_items WHERE year = from_year;

  -- Clone discount_codes (reset usage/dates)
  INSERT INTO discount_codes (code, discount_type, discount_value, max_uses, year, times_used, valid_from, valid_until)
  SELECT code, discount_type, discount_value, max_uses, to_year, 0, NULL, NULL
  FROM discount_codes WHERE year = from_year;

  -- Clone important_dates (shift month/day to new year, preserve slug/is_system/end_date)
  INSERT INTO important_dates (title, description, date, end_date, category, is_visible, year, notify_days_before, slug, is_system)
  SELECT title, description,
    (to_year || '-' || TO_CHAR(date, 'MM-DD'))::DATE,
    CASE WHEN end_date IS NOT NULL THEN (to_year || '-' || TO_CHAR(end_date, 'MM-DD'))::DATE ELSE NULL END,
    category, is_visible, to_year, notify_days_before, slug, is_system
  FROM important_dates WHERE year = from_year
  ON CONFLICT (year, slug) WHERE slug IS NOT NULL DO NOTHING;

END;
$$;
