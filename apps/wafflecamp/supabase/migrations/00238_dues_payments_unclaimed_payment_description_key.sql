-- One unlinked placeholder per payment line (see processGivebutterPayment: single insert
-- when no rows exist for payment_id + description). Prevents duplicate NULL-ticket rows
-- from concurrent transaction.succeeded handling and ensures ticket.created's atomic
-- UPDATE matches at most one row.
--
-- Note: givebutter_ticket_id already has a table UNIQUE from 00058 (non-null values only);
-- this index is unrelated and does not reuse that constraint name.
CREATE UNIQUE INDEX IF NOT EXISTS dues_payments_unclaimed_payment_description_key
  ON dues_payments (payment_id, description)
  WHERE givebutter_ticket_id IS NULL;
