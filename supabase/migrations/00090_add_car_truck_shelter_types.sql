-- Add car and truck shelter types, add shelter_description column
-- Existing constraint name comes from table creation in 00008

-- 1. Drop and recreate CHECK constraint on shelters.shelter_type
ALTER TABLE shelters DROP CONSTRAINT IF EXISTS shelters_shelter_type_check;
ALTER TABLE shelters ADD CONSTRAINT shelters_shelter_type_check
  CHECK (shelter_type IN ('rv', 'shiftpod', 'tent', 'hexayurt', 'other', 'car', 'truck'));

-- 2. Add shelter_description column (for "other" type)
ALTER TABLE shelters ADD COLUMN IF NOT EXISTS shelter_description TEXT;
COMMENT ON COLUMN shelters.shelter_description IS 'Required description when shelter_type is other';

-- 3. Data migration: convert existing car_truck application values to car
UPDATE applications SET shelter_type = 'car' WHERE shelter_type = 'car_truck';

-- 4. Update applications comment to reflect new values
COMMENT ON COLUMN applications.shelter_type IS 'Shelter type: joining_rv, bringing_rv, shiftpod_tent, car, truck, unsure';
