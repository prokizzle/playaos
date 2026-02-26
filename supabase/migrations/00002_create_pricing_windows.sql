-- Pricing windows: time-based pricing (early bird, regular, late)
CREATE TABLE pricing_windows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fee_tier_id UUID REFERENCES fee_tiers(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  base_amount DECIMAL(10,2) NOT NULL,
  min_amount DECIMAL(10,2),
  max_amount DECIMAL(10,2),
  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER pricing_windows_updated_at
  BEFORE UPDATE ON pricing_windows
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- Index for querying active windows
CREATE INDEX idx_pricing_windows_dates ON pricing_windows(year, starts_at, ends_at);
