-- Restore profile status on user_payment_status.
-- sendPaymentReminders filters active members through this view; 00275 recreated
-- the view without status, causing production cron failures.
--
-- NOTE: `CREATE OR REPLACE VIEW` does NOT support column-position changes.
-- 00275 produced the column order [user_id, name, email, year, ...] and this
-- migration inserts `status` between `email` and `year`, which Postgres rejects
-- with "cannot change name of view column 'year' to 'status'". The DROP + CREATE
-- pair below is forwards-only and idempotent. No other migration creates
-- objects that depend on this view (verified via grep over supabase/migrations).

DROP VIEW IF EXISTS public.user_payment_status;

CREATE VIEW public.user_payment_status AS
WITH current_year AS (
  SELECT EXTRACT(YEAR FROM now())::INT AS year
)
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status,
  cy.year,
  public.get_amount_owed(p.id, cy.year) AS amount_owed,
  public.get_amount_paid(p.id, cy.year) AS amount_paid,
  COALESCE(public.get_amount_owed(p.id, cy.year), 0) -
    COALESCE(public.get_amount_paid(p.id, cy.year), 0) AS balance,
  public.get_payment_status(p.id, cy.year) AS payment_status
FROM public.profiles p
CROSS JOIN current_year cy;
