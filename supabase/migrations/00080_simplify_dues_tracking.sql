-- Simplify Dues Tracking: Remove auto-assign RV fee trigger
--
-- With the new dues model:
-- - Base dues: Binary (paid any amount or not) - sliding scale means no pre-calculated "amount owed"
-- - RV dues: Binary (paid or not) - only required if user OWNS an RV shelter
--
-- The fee_assignments/fee_tiers tables are no longer used for dues tracking.
-- Dues are now tracked via dues_payments table with has_paid_base_dues and has_paid_rv_dues in member_dues_status view.

-- Drop the auto-assign RV fee trigger (no longer needed)
DROP TRIGGER IF EXISTS shelter_rv_fee_trigger ON shelters;

-- Keep the function for reference but mark as deprecated
COMMENT ON FUNCTION assign_rv_fee_tier() IS
  'DEPRECATED: No longer used as of 00080_simplify_dues_tracking.sql. '
  'Dues tracking now uses dues_payments table with binary paid/not-paid status. '
  'Kept for potential rollback only.';

-- Add comments explaining the change
COMMENT ON TABLE fee_assignments IS
  'LEGACY: No longer used for dues tracking as of 00080_simplify_dues_tracking.sql. '
  'Dues are now tracked via dues_payments table with has_paid_base_dues and has_paid_rv_dues. '
  'Retained for historical data and potential rollback.';

COMMENT ON TABLE fee_tiers IS
  'LEGACY: No longer used for dues tracking as of 00080_simplify_dues_tracking.sql. '
  'With sliding-scale dues, there is no pre-calculated "amount owed". '
  'Retained for historical data and potential rollback.';
