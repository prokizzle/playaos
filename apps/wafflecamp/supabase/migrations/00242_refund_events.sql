-- Stores incoming Givebutter refund.created webhook events.
--
-- refund.created provides an opaque transaction_id that cannot be correlated
-- with any ID in our payments table. Refunds are stored here and admins manually
-- link each unmatched refund to the correct payment via the payments admin page.
-- Linking triggers the same side effects as a webhook-driven refund (dues, scholarships, etc.).

CREATE TABLE refund_events (
  id                        uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  givebutter_refund_id      bigint      NOT NULL,
  givebutter_transaction_id bigint      NOT NULL,
  amount                    numeric(10, 2) NOT NULL,
  method                    text,
  reason                    text,
  status                    text        NOT NULL DEFAULT 'succeeded',
  refunded_at               timestamptz NOT NULL,
  payment_id                uuid        REFERENCES payments(id),
  linked_by                 uuid        REFERENCES profiles(id),
  linked_at                 timestamptz,
  raw_payload               jsonb       NOT NULL,
  created_at                timestamptz NOT NULL DEFAULT now()
);

-- Fast lookup of unmatched refunds for the admin panel.
CREATE INDEX refund_events_payment_id_idx ON refund_events (payment_id)
  WHERE payment_id IS NULL;

-- Admin and service roles need full access.
GRANT SELECT, INSERT, UPDATE ON refund_events TO authenticated;
GRANT SELECT, INSERT, UPDATE ON refund_events TO service_role;
