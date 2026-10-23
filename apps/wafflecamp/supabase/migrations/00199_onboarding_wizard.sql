-- 1. Track whether the member has completed the password gate
--    (true = either set a password or explicitly skipped)
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS onboarding_password_done boolean NOT NULL DEFAULT false;

-- 2. Track whether the member has completed the shelter wizard
--    (true = any path chosen, including undecided)
ALTER TABLE member_camp_years
  ADD COLUMN IF NOT EXISTS shelter_wizard_done boolean NOT NULL DEFAULT false;

-- 3. Allow an RV/trailer shelter to designate a specific dues payer
--    who may differ from the shelter owner (creator).
--    NULL means the shelter owner is the dues payer (default behaviour).
ALTER TABLE shelters
  ADD COLUMN IF NOT EXISTS rv_dues_payer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
