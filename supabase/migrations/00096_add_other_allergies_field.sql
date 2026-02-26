-- Add other_allergies free-text field so members can describe allergies
-- not covered by the standard checkbox options
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS other_allergies text;
