-- Update rollover_year() to remove references to dropped tables
-- (vendors, vendor_quotes, inventory_items were dropped in 00215)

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

  -- Clone discount_codes (reset usage/dates)
  INSERT INTO discount_codes (code, discount_type, discount_value, max_uses, year, current_uses, valid_from, valid_until)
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
