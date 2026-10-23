-- Fix WAFW-266: Paige Sato 3x duplicate shelter
-- Root cause: TOCTOU race on shelter creation (check-then-insert without DB constraint)

-- 1. Delete the 2 older duplicates, keep the most recently updated one
-- The keeper: 60852300-61c4-43c4-9426-4e19aa4b537f (updated 2026-04-03, 50 amp)
-- Duplicates: cb176e2b-..., 0a62969a-...

DELETE FROM shelter_assignments
WHERE shelter_id IN (
  'cb176e2b-7a03-439e-9b65-599e58a0b064',
  '0a62969a-ca7d-4a1c-82f1-6a6dfcc7435f'
);

DELETE FROM shelters
WHERE id IN (
  'cb176e2b-7a03-439e-9b65-599e58a0b064',
  '0a62969a-ca7d-4a1c-82f1-6a6dfcc7435f'
);

-- 2. Add unique constraint to prevent future duplicates
-- One shelter per owner per year
CREATE UNIQUE INDEX IF NOT EXISTS idx_shelters_owner_year_unique
  ON shelters (owner_user_id, year);
