-- WAFW-422 — Sync member_camp_years on dues payment (ghost-payer bug).
--
-- Problem: members whose dues are paid by a third party (Givebutter ticket
-- bought on their behalf) don't appear in the admin Dues page even though
-- their payment counts in Revenue by Dues Type. Root cause: `member_dues_status`
-- INNER JOINs `member_camp_years` for the current year, excluding any profile
-- without a current-year camp row.
--
-- Fix in 3 stages:
--   1. Relax view to LEFT JOIN — surfaces unregistered paid members.
--   2. Triggers — UPSERT camp_year row marking the member as 'attending' when
--      a dues line becomes claimed by a known user AND the parent payment has
--      succeeded. Two trigger paths cover both event orderings:
--        a. dues_payments INSERT/UPDATE OF user_id — when the user is set
--           after the payment already succeeded, or when both arrive together.
--        b. payments UPDATE OF payment_status → 'succeeded' — when the
--           dues_payments line was inserted while the payment was still
--           pending (the Givebutter ticket.created → transaction.succeeded
--           flow), then payment succeeds later.
--   3. Backfill — UPSERT camp_year rows for all current-year paid members
--      whose dues_payment has a user_id and the payment is succeeded.
--
-- Trade-off: trigger overwrites explicit 'not_attending' / 'undecided' if a
-- payment succeeds. Acceptable per WAFW-422 — payment = intent to attend.

-- Stage 1: rebuild member_dues_status view with LEFT JOIN
DROP VIEW IF EXISTS member_dues_status CASCADE;

CREATE VIEW member_dues_status AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  EXTRACT(year FROM now())::integer AS year,
  cy.attendance_response,
  COALESCE(has_user_logged_in(p.id), false) AS has_logged_in,
  EXISTS (
    SELECT 1
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_base_dues,
  EXISTS (
    SELECT 1
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_rv_dues,
  (
    SELECT dp.dues_type::text
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(year FROM now())::integer
    ORDER BY dp.created_at DESC, dp.id DESC
    LIMIT 1
  ) AS rv_type,
  COALESCE((
    SELECT SUM(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(year FROM now())::integer
      AND dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type, 'rv_30amp'::dues_type, 'rv_50amp'::dues_type])
  ), 0::numeric) AS total_paid,
  COALESCE((
    SELECT SUM(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(year FROM now())::integer
      AND dp.dues_type = 'donation'::dues_type
  ), 0::numeric) AS total_donations,
  EXISTS (
    SELECT 1
    FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
      AND s.year = EXTRACT(year FROM now())::integer
  ) AS owns_rv_shelter,
  (
    SELECT s.rv_amperage
    FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
      AND s.year = EXTRACT(year FROM now())::integer
    ORDER BY s.created_at DESC, s.id DESC
    LIMIT 1
  ) AS rv_amperage
FROM profiles p
LEFT JOIN member_camp_years cy
  ON cy.user_id = p.id
  AND cy.year = EXTRACT(year FROM now())::integer
WHERE p.status = 'active' OR p.role = 'admin'
ORDER BY p.name;

COMMENT ON VIEW member_dues_status IS
  'Member-level dues snapshot for the current camp year. LEFT JOIN on member_camp_years (WAFW-422) so 3rd-party-paid members surface even before they onboard for the year.';

-- Stage 2a: shared helper to upsert a single camp_year row.
-- NULL user_id is a no-op; member_camp_years.user_id is NOT NULL so an
-- accidental NULL insert would otherwise crash the parent transaction.
CREATE OR REPLACE FUNCTION ensure_camp_year_for_paid_dues(p_user_id UUID, p_year INT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL OR p_year IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO member_camp_years (user_id, year, attendance_response)
  VALUES (p_user_id, p_year, 'attending')
  ON CONFLICT (user_id, year) DO UPDATE
    SET attendance_response = 'attending',
        updated_at = NOW();
END;
$$;

COMMENT ON FUNCTION ensure_camp_year_for_paid_dues(UUID, INT) IS
  'WAFW-422 — UPSERT member_camp_years for (user_id, year). Used by sync triggers and backfill. No-ops on NULL user_id.';

-- Stage 2b: trigger on dues_payments INSERT/UPDATE OF user_id.
-- Covers two cases:
--   * dues_payments inserted with payment already succeeded.
--   * Ticket claim flow: line item inserted with payer user_id, then UPDATEd
--     to the real attendee. Fires on each user_id assignment.
-- Only fires when the parent payment is succeeded — pending payments don't
-- flip attendance until they actually succeed.
CREATE OR REPLACE FUNCTION sync_camp_year_from_dues_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status TEXT;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT payment_status INTO v_status FROM payments WHERE id = NEW.payment_id;
  IF v_status = 'succeeded' THEN
    PERFORM ensure_camp_year_for_paid_dues(NEW.user_id, NEW.year);
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION sync_camp_year_from_dues_payment() IS
  'WAFW-422 — fires on dues_payments INSERT and on user_id UPDATE. UPSERTs camp_year row only when the parent payment is succeeded.';

DROP TRIGGER IF EXISTS trg_dues_payment_sync_camp_year ON dues_payments;

CREATE TRIGGER trg_dues_payment_sync_camp_year
  AFTER INSERT OR UPDATE OF user_id ON dues_payments
  FOR EACH ROW
  EXECUTE FUNCTION sync_camp_year_from_dues_payment();

-- Stage 2c: trigger on payments UPDATE when status transitions to 'succeeded'.
-- Covers the Givebutter flow where dues_payments are inserted with the parent
-- payment still 'pending'; later the webhook flips status to 'succeeded'.
CREATE OR REPLACE FUNCTION sync_camp_year_from_payment_success()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO member_camp_years (user_id, year, attendance_response)
  SELECT DISTINCT dp.user_id, dp.year, 'attending'
  FROM dues_payments dp
  WHERE dp.payment_id = NEW.id
    AND dp.user_id IS NOT NULL
  ON CONFLICT (user_id, year) DO UPDATE
    SET attendance_response = 'attending',
        updated_at = NOW();
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION sync_camp_year_from_payment_success() IS
  'WAFW-422 — fires when payments.payment_status flips to succeeded. UPSERTs camp_year rows for every dues_payment tied to this payment.';

DROP TRIGGER IF EXISTS trg_payment_succeeded_sync_camp_year ON payments;

CREATE TRIGGER trg_payment_succeeded_sync_camp_year
  AFTER UPDATE OF payment_status ON payments
  FOR EACH ROW
  WHEN (NEW.payment_status = 'succeeded' AND OLD.payment_status IS DISTINCT FROM 'succeeded')
  EXECUTE FUNCTION sync_camp_year_from_payment_success();

-- Stage 3: backfill — UPSERT camp_year rows for all current-year paid members
-- whose dues_payment has a known user_id. Catches the 3 known ghosts from
-- WAFW-422 plus any others in the same bucket. NULL user_ids are excluded
-- to avoid the NOT NULL constraint on member_camp_years.user_id.
INSERT INTO member_camp_years (user_id, year, attendance_response)
SELECT DISTINCT dp.user_id, dp.year, 'attending'
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id
WHERE pay.payment_status = 'succeeded'
  AND dp.year = EXTRACT(year FROM now())::integer
  AND dp.user_id IS NOT NULL
ON CONFLICT (user_id, year) DO UPDATE
  SET attendance_response = 'attending',
      updated_at = NOW();
