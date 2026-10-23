-- Update rollover_year() after Givebutter discount codes became the source of truth.
-- Local year rollover no longer clones legacy discount_codes.

CREATE OR REPLACE FUNCTION rollover_year(from_year INT, to_year INT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  from_status TEXT;
  to_exists BOOLEAN;
BEGIN
  SELECT status INTO from_status FROM camp_years WHERE year = from_year;
  IF from_status IS NULL THEN
    RAISE EXCEPTION 'Camp year % does not exist', from_year;
  END IF;
  IF from_status <> 'finalized' THEN
    RAISE EXCEPTION 'Camp year % must be finalized before rollover (current status: %)', from_year, from_status;
  END IF;

  IF to_year <= from_year THEN
    RAISE EXCEPTION 'Target year % must be greater than source year %', to_year, from_year;
  END IF;

  SELECT EXISTS(SELECT 1 FROM camp_years WHERE year = to_year) INTO to_exists;
  IF to_exists THEN
    RAISE EXCEPTION 'Camp year % already exists', to_year;
  END IF;

  -- Create next year in planning mode; this is the lifecycle boundary
  -- between a finalized archive year and fresh planning operations.
  INSERT INTO camp_years (year, status, started_at, rolled_from_year)
  VALUES (to_year, 'planning', NOW(), from_year);

  -- Clone important_dates (same month/day in destination year, leap-safe clamping).
  INSERT INTO important_dates (title, description, date, end_date, category, is_visible, year, notify_days_before, slug, is_system)
  SELECT title, description,
    make_date(
      to_year,
      EXTRACT(month FROM date)::INT,
      LEAST(
        EXTRACT(day FROM date)::INT,
        EXTRACT(
          day FROM (
            date_trunc('month', make_date(to_year, EXTRACT(month FROM date)::INT, 1))
            + interval '1 month - 1 day'
          )
        )::INT
      )
    ),
    CASE
      WHEN end_date IS NOT NULL THEN make_date(
        to_year,
        EXTRACT(month FROM end_date)::INT,
        LEAST(
          EXTRACT(day FROM end_date)::INT,
          EXTRACT(
            day FROM (
              date_trunc('month', make_date(to_year, EXTRACT(month FROM end_date)::INT, 1))
              + interval '1 month - 1 day'
            )
          )::INT
        )
      )
      ELSE NULL
    END,
    category, is_visible, to_year, notify_days_before, slug, is_system
  FROM important_dates WHERE year = from_year
  ON CONFLICT (year, slug) WHERE slug IS NOT NULL DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION rollover_year(INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rollover_year(INT, INT) TO service_role;
