-- Fee tiers: admin-configurable membership pricing
CREATE TABLE fee_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  year INT NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(name, year)
);

-- Seed default tiers for 2026
INSERT INTO fee_tiers (name, display_name, amount, year) VALUES
  ('base', 'Base Dues', 995.00, 2026),
  ('rv_30amp', '30 Amp RV', 1500.00, 2026),
  ('rv_50amp', '50 Amp RV', 1800.00, 2026);

-- Updated at trigger
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fee_tiers_updated_at
  BEFORE UPDATE ON fee_tiers
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();
