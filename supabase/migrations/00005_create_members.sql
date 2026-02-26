-- Members: core member records
CREATE TABLE members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,

  -- Basic Info
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  emergency_contact TEXT,
  birthday DATE,
  profile_photo_path TEXT,

  -- Camp Status
  role TEXT DEFAULT 'applicant' CHECK (role IN ('applicant', 'member', 'admin')),
  status TEXT DEFAULT 'registered' CHECK (status IN (
    'registered', 'pending', 'invite_sent', 'interview_scheduled',
    'approved', 'active', 'rejected', 'inactive'
  )),
  is_attending_this_year BOOLEAN DEFAULT false,
  year_joined INT,
  years_attended INT[],

  -- Referrals
  referral_code VARCHAR(12) UNIQUE NOT NULL,

  -- Arrival/Departure
  arrival_date DATE,
  departure_date DATE,
  is_build_week BOOLEAN DEFAULT false,
  build_arrival_date DATE,
  is_strike BOOLEAN DEFAULT false,

  -- Preferences
  dietary_restrictions TEXT[],
  has_epipen BOOLEAN DEFAULT false,
  tshirt_size TEXT,
  cook_or_clean_preference TEXT CHECK (cook_or_clean_preference IN ('cook', 'clean', 'no_preference')),

  -- Payment
  fee_tier_id UUID REFERENCES fee_tiers(id),
  discount_code_id UUID REFERENCES discount_codes(id),
  amount_owed DECIMAL(10,2),
  amount_paid DECIMAL(10,2) DEFAULT 0,
  payment_status TEXT DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'scholarship')),

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Generate unique referral code
CREATE OR REPLACE FUNCTION generate_referral_code()
RETURNS TEXT AS $$
DECLARE
  chars TEXT := 'abcdefghijklmnopqrstuvwxyz0123456789';
  result TEXT := '';
  i INT;
BEGIN
  FOR i IN 1..8 LOOP
    result := result || substr(chars, floor(random() * length(chars) + 1)::int, 1);
  END LOOP;
  RETURN result;
END;
$$ LANGUAGE plpgsql;

-- Auto-generate referral code on insert
CREATE OR REPLACE FUNCTION set_referral_code()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.referral_code IS NULL OR NEW.referral_code = '' THEN
    LOOP
      NEW.referral_code := generate_referral_code();
      EXIT WHEN NOT EXISTS (SELECT 1 FROM members WHERE referral_code = NEW.referral_code);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER members_set_referral_code
  BEFORE INSERT ON members
  FOR EACH ROW
  EXECUTE FUNCTION set_referral_code();

CREATE TRIGGER members_updated_at
  BEFORE UPDATE ON members
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- Indexes
CREATE INDEX idx_members_email ON members(email);
CREATE INDEX idx_members_auth_user ON members(auth_user_id);
CREATE INDEX idx_members_referral_code ON members(referral_code);
CREATE INDEX idx_members_status ON members(status);
CREATE INDEX idx_members_role ON members(role);
