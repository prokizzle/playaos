-- Payment calculation functions and view
-- Replaces static amount_owed, amount_paid, payment_status fields with calculated values

-- Calculate amount owed for a user for a given year
-- Based on fee tier assignment minus any discounts applied
-- Handles different discount types: fixed, percent, set_price
CREATE OR REPLACE FUNCTION get_amount_owed(p_user_id UUID, p_year INT)
RETURNS NUMERIC AS $$
DECLARE
  v_fee_amount NUMERIC;
  v_total_discount NUMERIC := 0;
  v_discount RECORD;
BEGIN
  -- Get the base fee amount
  SELECT ft.amount INTO v_fee_amount
  FROM fee_assignments fa
  JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
  WHERE fa.user_id = p_user_id AND fa.year = p_year;

  IF v_fee_amount IS NULL THEN
    RETURN NULL;
  END IF;

  -- Calculate total discounts
  FOR v_discount IN
    SELECT dc.discount_type, dc.discount_value
    FROM discounts_applied da
    JOIN discount_codes dc ON dc.id = da.discount_code_id
    WHERE da.user_id = p_user_id AND da.year = p_year
  LOOP
    CASE v_discount.discount_type
      WHEN 'fixed' THEN
        v_total_discount := v_total_discount + v_discount.discount_value;
      WHEN 'percent' THEN
        v_total_discount := v_total_discount + (v_fee_amount * v_discount.discount_value / 100);
      WHEN 'set_price' THEN
        -- set_price overrides the fee entirely
        RETURN v_discount.discount_value;
    END CASE;
  END LOOP;

  RETURN GREATEST(v_fee_amount - v_total_discount, 0);
END;
$$ LANGUAGE plpgsql STABLE;

-- Calculate amount paid for a user for a given year
-- Based on completed payments
CREATE OR REPLACE FUNCTION get_amount_paid(p_user_id UUID, p_year INT)
RETURNS NUMERIC AS $$
  SELECT COALESCE(SUM(amount), 0)
  FROM payments
  WHERE user_id = p_user_id
    AND EXTRACT(YEAR FROM payment_date) = p_year
    AND payment_status = 'succeeded';
$$ LANGUAGE sql STABLE;

-- Calculate payment status for a user for a given year
CREATE OR REPLACE FUNCTION get_payment_status(p_user_id UUID, p_year INT)
RETURNS TEXT AS $$
DECLARE
  v_owed NUMERIC;
  v_paid NUMERIC;
BEGIN
  v_owed := COALESCE(get_amount_owed(p_user_id, p_year), 0);
  v_paid := COALESCE(get_amount_paid(p_user_id, p_year), 0);

  IF v_owed = 0 AND v_paid = 0 THEN
    RETURN 'unpaid';
  ELSIF v_paid >= v_owed THEN
    RETURN 'paid';
  ELSIF v_paid > 0 THEN
    RETURN 'partial';
  ELSE
    RETURN 'unpaid';
  END IF;
END;
$$ LANGUAGE plpgsql STABLE;

-- View for current year payment status
-- Convenient for admin dashboards and user-facing pages
CREATE OR REPLACE VIEW user_payment_status AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  EXTRACT(YEAR FROM now())::INT AS year,
  get_amount_owed(p.id, EXTRACT(YEAR FROM now())::INT) AS amount_owed,
  get_amount_paid(p.id, EXTRACT(YEAR FROM now())::INT) AS amount_paid,
  COALESCE(get_amount_owed(p.id, EXTRACT(YEAR FROM now())::INT), 0) -
    COALESCE(get_amount_paid(p.id, EXTRACT(YEAR FROM now())::INT), 0) AS balance,
  get_payment_status(p.id, EXTRACT(YEAR FROM now())::INT) AS payment_status
FROM profiles p;

-- Helper function to get full payment details for a user
CREATE OR REPLACE FUNCTION get_user_payment_details(p_user_id UUID, p_year INT DEFAULT NULL)
RETURNS TABLE (
  out_user_id UUID,
  out_year INT,
  fee_tier_name TEXT,
  fee_tier_amount NUMERIC,
  total_discounts NUMERIC,
  amount_owed NUMERIC,
  amount_paid NUMERIC,
  balance NUMERIC,
  payment_status TEXT
) AS $$
DECLARE
  v_year INT := COALESCE(p_year, EXTRACT(YEAR FROM now())::INT);
  v_fee_amount NUMERIC;
  v_amount_owed NUMERIC;
  v_amount_paid NUMERIC;
BEGIN
  v_amount_owed := get_amount_owed(p_user_id, v_year);
  v_amount_paid := get_amount_paid(p_user_id, v_year);

  SELECT ft.amount INTO v_fee_amount
  FROM fee_assignments fa
  JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
  WHERE fa.user_id = p_user_id AND fa.year = v_year;

  RETURN QUERY
  SELECT
    p_user_id,
    v_year,
    ft.name,
    ft.amount,
    COALESCE(ft.amount - v_amount_owed, 0), -- Calculated total discounts
    v_amount_owed,
    v_amount_paid,
    COALESCE(v_amount_owed, 0) - COALESCE(v_amount_paid, 0),
    get_payment_status(p_user_id, v_year)
  FROM fee_assignments fa
  JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
  WHERE fa.user_id = p_user_id AND fa.year = v_year;
END;
$$ LANGUAGE plpgsql STABLE;
