-- Persist email_marketing_opt_in from signup (magic-link) when a new profile is created.
-- apply/signup passes data: { email_marketing_opt_in: true } in signInWithOtp; that becomes
-- raw_user_meta_data. Previously handle_new_user() did not copy it to profiles.

CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  raw_name TEXT;
  space_pos INT;
  opt_in BOOLEAN;
  opt_in_ts TIMESTAMPTZ;
BEGIN
  raw_name := COALESCE(NEW.raw_user_meta_data->>'name', 'New User');
  space_pos := position(' ' IN raw_name);

  -- Respect signup opt-in from magic-link form (stored in user_metadata)
  opt_in := COALESCE((NEW.raw_user_meta_data->>'email_marketing_opt_in')::boolean, false);
  IF opt_in THEN
    opt_in_ts := NOW();
  ELSE
    opt_in_ts := NULL;
  END IF;

  INSERT INTO public.profiles (id, first_name, last_name, email, referral_code, email_marketing_opt_in, marketing_opt_in_at)
  VALUES (
    NEW.id,
    CASE WHEN space_pos > 0 THEN left(raw_name, space_pos - 1) ELSE raw_name END,
    CASE WHEN space_pos > 0 THEN substring(raw_name FROM space_pos + 1) ELSE '' END,
    COALESCE(NEW.email, ''),
    '',
    opt_in,
    opt_in_ts
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
