-- SAP day-level allocations: how many SAPs are available per access date
-- The org distributes SAPs in batches by day-of-access
-- (e.g., 5 SAPs for Aug 20, 3 SAPs for Aug 21)

CREATE TABLE IF NOT EXISTS sap_day_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE),
  access_date DATE NOT NULL,
  slots_available INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(year, access_date)
);

-- RLS
ALTER TABLE sap_day_allocations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage SAP day allocations"
  ON sap_day_allocations
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Index for efficient year lookups
CREATE INDEX IF NOT EXISTS idx_sap_day_allocations_year ON sap_day_allocations(year);

-- Replace the old total-only trigger with a per-day check
CREATE OR REPLACE FUNCTION check_sap_allocation_limit()
RETURNS TRIGGER AS $$
DECLARE
  current_count INTEGER;
  day_limit INTEGER;
  total_count INTEGER;
  total_limit INTEGER;
BEGIN
  -- Per-day check: if day allocations exist for this year, enforce per-day limits
  IF NEW.arrival_date IS NOT NULL THEN
    SELECT slots_available INTO day_limit
    FROM sap_day_allocations
    WHERE year = NEW.year
      AND access_date = NEW.arrival_date;

    IF day_limit IS NOT NULL THEN
      SELECT COUNT(*) INTO current_count
      FROM sap_assignments
      WHERE year = NEW.year
        AND arrival_date = NEW.arrival_date;

      IF current_count >= day_limit THEN
        RAISE EXCEPTION 'SAP day allocation limit reached for % on %. Maximum: %, Current: %',
          NEW.year, NEW.arrival_date, day_limit, current_count;
      END IF;

      RETURN NEW;
    END IF;
  END IF;

  -- Fallback: total allocation check (original behavior)
  SELECT COUNT(*) INTO total_count
  FROM sap_assignments
  WHERE year = NEW.year;

  SELECT total_allocated INTO total_limit
  FROM sap_allocations
  WHERE year = NEW.year;

  IF total_limit IS NULL THEN
    RETURN NEW;
  END IF;

  IF total_count >= total_limit THEN
    RAISE EXCEPTION 'SAP allocation limit reached for year %. Maximum: %, Current: %',
      NEW.year, total_limit, total_count;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
