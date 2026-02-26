-- Important dates: admin-managed timeline
CREATE TABLE important_dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  date DATE NOT NULL,
  category TEXT CHECK (category IN ('dues', 'documents', 'tickets', 'event', 'other')),
  is_visible BOOLEAN DEFAULT true,
  year INT NOT NULL,
  notify_days_before INT[],
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER important_dates_updated_at
  BEFORE UPDATE ON important_dates
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_important_dates_year ON important_dates(year);
CREATE INDEX idx_important_dates_date ON important_dates(date);
