-- Payments: payment records from Givebutter webhooks
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members(id) ON DELETE SET NULL,
  givebutter_transaction_id TEXT UNIQUE,
  amount DECIMAL(10,2) NOT NULL,
  payment_method TEXT,
  payment_status TEXT DEFAULT 'pending' CHECK (payment_status IN ('pending', 'succeeded', 'failed', 'refunded')),
  payment_date TIMESTAMPTZ,
  raw_webhook_data JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_payments_member ON payments(member_id);
CREATE INDEX idx_payments_transaction ON payments(givebutter_transaction_id);
CREATE INDEX idx_payments_date ON payments(payment_date);
