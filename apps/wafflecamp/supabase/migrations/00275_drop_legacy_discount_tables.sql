-- Drop legacy local discount-code mirror after Givebutter became the source of truth.
-- The production cutover must retain a private dump of discount_codes and discounts_applied
-- before this migration is applied.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM scholarships
    WHERE status IN ('assigned', 'used', 'expired')
      AND givebutter_discount_code_id IS NULL
  ) THEN
    RAISE EXCEPTION
      'Cannot drop legacy discount tables: non-deleted scholarships still need givebutter_discount_code_id backfill.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.get_amount_owed(p_user_id UUID, p_year INT)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_fee_amount NUMERIC;
BEGIN
  SELECT SUM(ft.amount) INTO v_fee_amount
  FROM fee_assignments fa
  JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
  WHERE fa.user_id = p_user_id AND fa.year = p_year;

  IF v_fee_amount IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN v_fee_amount;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_payment_status(p_user_id UUID, p_year INT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_owed NUMERIC;
  v_paid NUMERIC;
BEGIN
  v_owed := COALESCE(public.get_amount_owed(p_user_id, p_year), 0);
  v_paid := COALESCE(public.get_amount_paid(p_user_id, p_year), 0);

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
$$;

CREATE OR REPLACE VIEW public.user_payment_status AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  EXTRACT(YEAR FROM now())::INT AS year,
  public.get_amount_owed(p.id, EXTRACT(YEAR FROM now())::INT) AS amount_owed,
  public.get_amount_paid(p.id, EXTRACT(YEAR FROM now())::INT) AS amount_paid,
  COALESCE(public.get_amount_owed(p.id, EXTRACT(YEAR FROM now())::INT), 0) -
    COALESCE(public.get_amount_paid(p.id, EXTRACT(YEAR FROM now())::INT), 0) AS balance,
  public.get_payment_status(p.id, EXTRACT(YEAR FROM now())::INT) AS payment_status
FROM profiles p;

CREATE OR REPLACE FUNCTION public.get_user_payment_details(p_user_id UUID, p_year INT DEFAULT NULL)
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
) 
LANGUAGE plpgsql
STABLE
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_year INT := COALESCE(p_year, EXTRACT(YEAR FROM now())::INT);
  v_amount_owed NUMERIC;
  v_amount_paid NUMERIC;
BEGIN
  v_amount_owed := public.get_amount_owed(p_user_id, v_year);
  v_amount_paid := public.get_amount_paid(p_user_id, v_year);

  RETURN QUERY
  SELECT
    p_user_id,
    v_year,
    string_agg(ft.name, ', ' ORDER BY ft.name),
    COALESCE(SUM(ft.amount), 0),
    0,
    v_amount_owed,
    v_amount_paid,
    COALESCE(v_amount_owed, 0) - COALESCE(v_amount_paid, 0),
    public.get_payment_status(p_user_id, v_year)
  FROM fee_assignments fa
  JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
  WHERE fa.user_id = p_user_id AND fa.year = v_year
  GROUP BY fa.user_id, fa.year;
END;
$$;

DROP TABLE IF EXISTS discounts_applied;

ALTER TABLE scholarships DROP CONSTRAINT IF EXISTS scholarships_discount_code_id_fkey;
ALTER TABLE scholarships DROP COLUMN IF EXISTS discount_code_id;

ALTER TABLE members_backup DROP CONSTRAINT IF EXISTS members_discount_code_id_fkey;
ALTER TABLE members_backup DROP COLUMN IF EXISTS discount_code_id;

DROP TABLE IF EXISTS discount_codes;
DROP FUNCTION IF EXISTS increment_discount_code_usage(uuid);
