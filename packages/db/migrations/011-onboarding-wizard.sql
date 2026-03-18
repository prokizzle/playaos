-- PLA-61: Add columns for member onboarding wizard

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS onboarding_password_done boolean NOT NULL DEFAULT false;

ALTER TABLE member_camp_years
  ADD COLUMN IF NOT EXISTS shelter_wizard_done boolean NOT NULL DEFAULT false;

ALTER TABLE shelters
  ADD COLUMN IF NOT EXISTS rv_dues_payer_user_id uuid REFERENCES profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_shelters_rv_dues_payer
  ON shelters (rv_dues_payer_user_id)
  WHERE rv_dues_payer_user_id IS NOT NULL;
