-- 1. Add new dues_type enum values for tiered membership
--    Must be in a separate transaction from views that reference them.
ALTER TYPE dues_type ADD VALUE IF NOT EXISTS 'standard_dues';
ALTER TYPE dues_type ADD VALUE IF NOT EXISTS 'supporter_dues';
ALTER TYPE dues_type ADD VALUE IF NOT EXISTS 'patron_dues';

-- 2. Add new fee_tiers rows for the additional dues tiers
INSERT INTO fee_tiers (name, display_name, amount, year)
VALUES
  ('standard', 'Standard Dues', 1747.00, 2026),
  ('supporter', 'Supporter Dues', 2747.00, 2026),
  ('patron', 'Patron Dues', 3747.00, 2026)
ON CONFLICT (name, year) DO NOTHING;
