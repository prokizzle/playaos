-- Add refund tracking columns
-- payments.refunded_at: when Givebutter reported the refund
-- dues_payments.refunded: flag to mark individual dues line items as refunded

ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

ALTER TABLE dues_payments ADD COLUMN IF NOT EXISTS refunded BOOLEAN DEFAULT FALSE;

-- Index for querying refunded payments
CREATE INDEX IF NOT EXISTS idx_payments_refunded_at ON payments(refunded_at) WHERE refunded_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dues_payments_refunded ON dues_payments(refunded) WHERE refunded = TRUE;
