-- Add paid_by_user_id to track when someone pays for another member
ALTER TABLE dues_payments
  ADD COLUMN paid_by_user_id UUID REFERENCES profiles(id);

COMMENT ON COLUMN dues_payments.paid_by_user_id IS
  'The user who funded this payment, when different from the dues recipient (user_id)';
