-- Add end_date column for date ranges (e.g., "Build Week: Mar 4–10")
-- When end_date is NULL, the date is a single day.
-- When end_date is set, date is the range start and end_date is the range end.
ALTER TABLE important_dates ADD COLUMN end_date date;

-- Add 'system' category for data-driven event phases (build week, strike, etc.)
ALTER TABLE important_dates DROP CONSTRAINT IF EXISTS important_dates_category_check;
ALTER TABLE important_dates ADD CONSTRAINT important_dates_category_check
  CHECK (category = ANY (ARRAY['dues'::text, 'documents'::text, 'tickets'::text, 'event'::text, 'other'::text, 'system'::text]));

-- Ensure end_date >= date when both are set
ALTER TABLE important_dates ADD CONSTRAINT important_dates_end_date_check
  CHECK (end_date IS NULL OR end_date >= date);
