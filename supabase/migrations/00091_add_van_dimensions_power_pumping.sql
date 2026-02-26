-- Add van shelter type, dimension columns (L/W/H), and vehicle-specific booleans

-- 1. Update CHECK constraint to include 'van'
ALTER TABLE shelters DROP CONSTRAINT IF EXISTS shelters_shelter_type_check;
ALTER TABLE shelters ADD CONSTRAINT shelters_shelter_type_check
  CHECK (shelter_type IN ('rv', 'shiftpod', 'tent', 'hexayurt', 'other', 'car', 'truck', 'van'));

-- 2. Add generic dimension columns (L/W/H in feet)
ALTER TABLE shelters ADD COLUMN IF NOT EXISTS shelter_length_ft NUMERIC;
ALTER TABLE shelters ADD COLUMN IF NOT EXISTS shelter_width_ft NUMERIC;
ALTER TABLE shelters ADD COLUMN IF NOT EXISTS shelter_height_ft NUMERIC;

-- 3. Add vehicle-specific boolean columns
ALTER TABLE shelters ADD COLUMN IF NOT EXISTS needs_power BOOLEAN DEFAULT false;
ALTER TABLE shelters ADD COLUMN IF NOT EXISTS needs_pumping BOOLEAN DEFAULT false;

-- 4. Update applications comment to reflect van option
COMMENT ON COLUMN applications.shelter_type IS 'Shelter type: joining_rv, bringing_rv, shiftpod_tent, car, truck, van, unsure';
