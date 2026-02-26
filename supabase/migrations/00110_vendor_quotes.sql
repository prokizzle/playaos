-- Migration: Add vendor quote tracking
-- Per-year quotes with prior year comparison, deadline, and outreach tracking

CREATE TABLE vendor_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  quote_amount NUMERIC,
  prior_year_amount NUMERIC,
  deadline DATE,
  estimate_received BOOLEAN DEFAULT FALSE,
  email_sent_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (vendor_id, year)
);

-- RLS
ALTER TABLE vendor_quotes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage vendor quotes"
  ON vendor_quotes
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Indexes
CREATE INDEX idx_vendor_quotes_vendor_id ON vendor_quotes(vendor_id);
CREATE INDEX idx_vendor_quotes_year ON vendor_quotes(year);
