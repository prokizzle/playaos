ALTER TABLE important_dates ADD COLUMN IF NOT EXISTS end_date date;

ALTER TABLE important_dates
  DROP CONSTRAINT IF EXISTS important_dates_end_date_check;

ALTER TABLE important_dates
  ADD CONSTRAINT important_dates_end_date_check
  CHECK (end_date IS NULL OR end_date >= date);
