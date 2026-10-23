-- Keep legacy helper functions aligned with current schema names.
-- Earlier functions referenced year-scoped columns that now live in
-- member_camp_years and an old important_dates.date_value column.

CREATE OR REPLACE FUNCTION public.calculate_trash_quota(user_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_mode transport_mode;
BEGIN
  SELECT mcy.transport_mode
  INTO v_mode
  FROM public.member_camp_years mcy
  WHERE mcy.user_id = calculate_trash_quota.user_id
    AND mcy.year = EXTRACT(YEAR FROM CURRENT_DATE)::integer;

  RETURN CASE
    WHEN v_mode IN ('rv', 'personal_vehicle') THEN 2
    WHEN v_mode = 'burner_bus' THEN 1
    ELSE 2
  END;
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_sap_needs()
RETURNS TABLE (
  user_id uuid,
  name text,
  arrival_date date,
  transport_mode transport_mode,
  needs_sap boolean,
  exemption_reason text
)
LANGUAGE plpgsql
STABLE
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_gate_open_date date;
  v_year integer := EXTRACT(YEAR FROM CURRENT_DATE)::integer;
BEGIN
  SELECT important_dates.date
  INTO v_gate_open_date
  FROM public.important_dates
  WHERE important_dates.title ILIKE '%gate%open%'
    AND important_dates.year = v_year
  ORDER BY important_dates.date
  LIMIT 1;

  IF v_gate_open_date IS NULL THEN
    v_gate_open_date := (v_year || '-08-25')::date;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    mcy.arrival_date,
    mcy.transport_mode,
    (mcy.arrival_date < v_gate_open_date AND mcy.transport_mode IS DISTINCT FROM 'burner_bus'::transport_mode),
    CASE
      WHEN mcy.arrival_date >= v_gate_open_date THEN 'Arriving after gate open'
      WHEN mcy.transport_mode = 'burner_bus'::transport_mode THEN 'Burner Bus exempt from SAP'
      ELSE NULL
    END
  FROM public.profiles p
  JOIN public.member_camp_years mcy
    ON mcy.user_id = p.id
    AND mcy.year = v_year
  WHERE p.status IN ('active', 'approved')
    AND mcy.attendance_response = 'attending'
    AND mcy.arrival_date IS NOT NULL
  ORDER BY mcy.arrival_date;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_user_notifications(uid uuid)
RETURNS TABLE (
  id uuid,
  category text,
  title text,
  body text,
  data jsonb,
  sent_at timestamptz,
  created_at timestamptz,
  read_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_user_role text;
BEGIN
  IF auth.uid() IS NULL OR uid IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Access denied: uid must match authenticated user';
  END IF;

  SELECT CASE WHEN p.role = 'super_admin' THEN 'admin' ELSE p.role END
  INTO v_user_role
  FROM public.profiles p
  WHERE p.id = uid;

  RETURN QUERY
  SELECT
    nl.id,
    nl.category,
    nl.title,
    nl.body,
    nl.data,
    nl.sent_at,
    nl.created_at,
    nr.read_at
  FROM public.notification_log nl
  LEFT JOIN public.notification_reads nr
    ON nr.notification_id = nl.id AND nr.user_id = uid
  WHERE nl.status = 'sent'
    AND (
      uid = ANY(nl.user_ids)
      OR (
        nl.user_ids = '{}'
        AND (
          nl.data->>'audience' = 'all'
          OR nl.data->>'audience' = v_user_role
        )
      )
    )
  ORDER BY nl.created_at DESC
  LIMIT 100;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_referral_code()
RETURNS text
LANGUAGE plpgsql
SET search_path TO public, pg_temp
AS $$
DECLARE
  chars text := 'abcdefghijklmnopqrstuvwxyz0123456789';
  result text := '';
BEGIN
  WHILE length(result) < 8 LOOP
    result := result || substr(chars, floor(random() * length(chars) + 1)::integer, 1);
  END LOOP;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_user_payment_details(p_user_id uuid, p_year integer DEFAULT NULL)
RETURNS TABLE (
  out_user_id uuid,
  out_year integer,
  fee_tier_name text,
  fee_tier_amount numeric,
  total_discounts numeric,
  amount_owed numeric,
  amount_paid numeric,
  balance numeric,
  payment_status text
)
LANGUAGE plpgsql
STABLE
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_year integer := COALESCE(p_year, EXTRACT(YEAR FROM now())::integer);
  v_amount_owed numeric;
  v_amount_paid numeric;
BEGIN
  v_amount_owed := public.get_amount_owed(p_user_id, v_year);
  v_amount_paid := public.get_amount_paid(p_user_id, v_year);

  RETURN QUERY
  SELECT
    p_user_id,
    v_year,
    ft.name,
    ft.amount,
    COALESCE(ft.amount - v_amount_owed, 0),
    v_amount_owed,
    v_amount_paid,
    COALESCE(v_amount_owed, 0) - COALESCE(v_amount_paid, 0),
    public.get_payment_status(p_user_id, v_year)
  FROM public.fee_assignments fa
  JOIN public.fee_tiers ft ON ft.id = fa.fee_tier_id
  WHERE fa.user_id = p_user_id AND fa.year = v_year;
END;
$$;
