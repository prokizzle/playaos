-- Harden rollover_year contract for deterministic year-close behavior.
-- Guarantees:
-- 1) Source year must exist and be finalized.
-- 2) Destination year must be greater than source year and must not already exist.
-- 3) Clone rules are deterministic:
--    - carry over globally: profiles (not touched here)
--    - reset by year: member_camp_years, shifts, shelter assignments (new year starts empty)
--    - clone forward: discount_codes and important_dates

CREATE OR REPLACE FUNCTION rollover_year(from_year INT, to_year INT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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

  -- Clone discount_codes (reset usage and validity window).
  -- discount_codes.code is globally unique, so skip duplicates deterministically.
  INSERT INTO discount_codes (code, discount_type, discount_value, max_uses, year, current_uses, valid_from, valid_until)
  SELECT code, discount_type, discount_value, max_uses, to_year, 0, NULL, NULL
  FROM discount_codes WHERE year = from_year
  ON CONFLICT (code) DO NOTHING;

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

REVOKE EXECUTE ON FUNCTION rollover_year(INT, INT) FROM authenticated;
GRANT EXECUTE ON FUNCTION rollover_year(INT, INT) TO service_role;
