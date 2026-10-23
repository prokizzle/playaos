-- Migration: Add year rollover function
-- Enables "Finalize Year X / Begin Year Y" workflow for admins
-- Clones year-scoped data (vendors, quotes, inventory, discounts, dates)
-- Resets attendance tracking on profiles

CREATE OR REPLACE FUNCTION rollover_year(from_year INT, to_year INT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  from_status TEXT;
BEGIN
  -- 1. Validate: from_year must exist and be finalized
  SELECT status INTO from_status
  FROM camp_years
  WHERE year = from_year;

  IF from_status IS NULL THEN
    RAISE EXCEPTION 'Camp year % does not exist', from_year;
  END IF;

  IF from_status <> 'finalized' THEN
    RAISE EXCEPTION 'Camp year % must be finalized before rollover (current status: %)', from_year, from_status;
  END IF;

  -- 2. Insert new camp_years row (idempotent)
  INSERT INTO camp_years (year, status, started_at, rolled_from_year)
  VALUES (to_year, 'planning', NOW(), from_year)
  ON CONFLICT (year) DO NOTHING;

  -- 3. Clone vendors with ID mapping for linked quotes
  WITH vendor_map AS (
    INSERT INTO vendors (name, contact_name, contact_email, contact_phone, service_type, vendor_type, website, notes, year)
    SELECT name, contact_name, contact_email, contact_phone, service_type, vendor_type, website, notes, to_year
    FROM vendors
    WHERE year = from_year
    RETURNING id AS new_id, name
  ),
  old_vendors AS (
    SELECT id AS old_id, name, ROW_NUMBER() OVER (ORDER BY id) AS rn
    FROM vendors
    WHERE year = from_year
  ),
  new_vendors AS (
    SELECT new_id, name, ROW_NUMBER() OVER (ORDER BY new_id) AS rn
    FROM vendor_map
  ),
  id_map AS (
    SELECT o.old_id, n.new_id
    FROM old_vendors o
    JOIN new_vendors n ON o.rn = n.rn
  )
  -- 4. Clone vendor_quotes linked to cloned vendors (reset financial fields)
  INSERT INTO vendor_quotes (vendor_id, year, notes)
  SELECT m.new_id, to_year, vq.notes
  FROM vendor_quotes vq
  JOIN id_map m ON m.old_id = vq.vendor_id
  WHERE vq.year = from_year;

  -- 5. Clone inventory_items (reset quantities, keep definitions)
  INSERT INTO inventory_items (name, description, category, location, quantity_needed, unit_cost, purchase_url, notes, year, quantity_on_hand, need_to_purchase)
  SELECT name, description, category, location, quantity_needed, unit_cost, purchase_url, notes, to_year, 0, FALSE
  FROM inventory_items
  WHERE year = from_year;

  -- 6. Clone discount_codes (reset usage and dates, keep structure)
  INSERT INTO discount_codes (code, description, discount_type, discount_value, applies_to, max_uses, is_active, year, current_uses, valid_from, valid_until)
  SELECT code, description, discount_type, discount_value, applies_to, max_uses, is_active, to_year, 0, NULL, NULL
  FROM discount_codes
  WHERE year = from_year;

  -- 7. Clone important_dates (adjust year in date, keep metadata)
  INSERT INTO important_dates (title, description, date, category, is_visible, year, notify_days_before)
  SELECT title, description,
    -- Shift date to the new year (same month/day)
    (to_year || '-' || TO_CHAR(date, 'MM-DD'))::DATE,
    category, is_visible, to_year, notify_days_before
  FROM important_dates
  WHERE year = from_year;

  -- 8. Reset attendance for all profiles
  UPDATE profiles SET is_attending_this_year = NULL;
END;
$$;

-- Grant execute to authenticated users (RLS on camp_years controls who can trigger it)
GRANT EXECUTE ON FUNCTION rollover_year(INT, INT) TO authenticated;
