# Users & Profiles Refactor + Anonymous Auth

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Refactor from member-centric to user-centric data model, enabling anonymous auth for applicants.

**Architecture:** `auth.users` becomes the central identity. Profiles store flat user attributes. All other tables FK directly to `auth.users.id`. Payment tracking becomes calculated from transactions, not stored fields.

**Tech Stack:** Supabase Auth (anonymous + OTP), PostgreSQL migrations, Next.js server actions

---

## Current vs. Target Architecture

### Current (member-centric)
```
auth.users
    ↓ (auth_user_id)
members ← applications (member_id)
        ← payments (member_id)
        ← shift_signups (member_id)
        ← document_signatures (member_id)
```

Problems:
- Indirect FK relationship (must join through members to get to auth.users)
- Payment tracking stored as static fields (amount_owed, amount_paid)
- Members table conflates identity, profile, and transactional data
- Anonymous auth doesn't fit cleanly

### Target (user-centric)
```
auth.users (Supabase managed)
    │
    ├── profiles (1:1, id = auth.users.id)
    │       - Flat attributes: name, phone, email, dietary, emergency contact
    │       - Camp info: role, status, referral_code
    │       - Event logistics: arrival/departure dates, build_week, strike
    │
    ├── applications (user_id FK)
    ├── payments (user_id FK)
    ├── shift_signups (user_id FK)
    ├── document_signatures (user_id FK)
    ├── fee_assignments (user_id FK) - NEW
    └── discounts_applied (user_id FK) - NEW
```

Benefits:
- Direct FK to auth.users everywhere
- Anonymous users work naturally (they exist in auth.users)
- Payment tracking is calculated, not stored
- Clean separation: profiles = who you are, other tables = relationships/transactions

---

## New Tables

### profiles
```sql
CREATE TABLE profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  birthday DATE,
  dietary_restrictions TEXT[],
  emergency_contact TEXT,
  tshirt_size TEXT,
  profile_photo_path TEXT,
  referral_code TEXT UNIQUE NOT NULL,
  role TEXT DEFAULT 'applicant' CHECK (role IN ('admin', 'member', 'applicant')),
  status TEXT DEFAULT 'pending' CHECK (status IN ('active', 'approved', 'pending', 'registered', 'rejected', 'inactive')),
  arrival_date DATE,
  departure_date DATE,
  build_arrival_date DATE,
  is_build_week BOOLEAN DEFAULT false,
  is_strike BOOLEAN DEFAULT false,
  is_attending_this_year BOOLEAN DEFAULT false,
  cook_or_clean_preference TEXT,
  has_epipen BOOLEAN DEFAULT false,
  year_joined INT,
  years_attended INT[],
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Auto-create profile on user signup
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, name, email, referral_code)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'name', 'New User'),
    NEW.email,
    substr(gen_random_uuid()::text, 1, 8)
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();
```

### fee_assignments
```sql
CREATE TABLE fee_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  year INT NOT NULL,
  fee_tier_id UUID NOT NULL REFERENCES fee_tiers(id),
  assigned_at TIMESTAMPTZ DEFAULT now(),
  assigned_by UUID REFERENCES auth.users(id),
  UNIQUE(user_id, year)
);
```

### discounts_applied
```sql
CREATE TABLE discounts_applied (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  year INT NOT NULL,
  discount_code_id UUID NOT NULL REFERENCES discount_codes(id),
  applied_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, year, discount_code_id)
);
```

---

## Payment Tracking (Calculated)

Remove from profiles: `amount_owed`, `amount_paid`, `payment_status`, `fee_tier_id`, `discount_code_id`

### Calculate amount owed
```sql
CREATE OR REPLACE FUNCTION get_amount_owed(p_user_id UUID, p_year INT)
RETURNS NUMERIC AS $$
  SELECT
    COALESCE(ft.amount, 0) - COALESCE(SUM(dc.discount_amount), 0)
  FROM fee_assignments fa
  LEFT JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
  LEFT JOIN discounts_applied da ON da.user_id = fa.user_id AND da.year = fa.year
  LEFT JOIN discount_codes dc ON dc.id = da.discount_code_id
  WHERE fa.user_id = p_user_id AND fa.year = p_year
  GROUP BY ft.amount;
$$ LANGUAGE sql STABLE;
```

### Calculate amount paid
```sql
CREATE OR REPLACE FUNCTION get_amount_paid(p_user_id UUID, p_year INT)
RETURNS NUMERIC AS $$
  SELECT COALESCE(SUM(amount), 0)
  FROM payments
  WHERE user_id = p_user_id
    AND EXTRACT(YEAR FROM payment_date) = p_year
    AND payment_status = 'completed';
$$ LANGUAGE sql STABLE;
```

### View for convenience
```sql
CREATE VIEW user_payment_status AS
SELECT
  u.id AS user_id,
  EXTRACT(YEAR FROM now())::INT AS year,
  get_amount_owed(u.id, EXTRACT(YEAR FROM now())::INT) AS amount_owed,
  get_amount_paid(u.id, EXTRACT(YEAR FROM now())::INT) AS amount_paid,
  get_amount_owed(u.id, EXTRACT(YEAR FROM now())::INT) -
    get_amount_paid(u.id, EXTRACT(YEAR FROM now())::INT) AS balance
FROM auth.users u;
```

---

## FK Migration

### applications
```sql
ALTER TABLE applications ADD COLUMN user_id UUID REFERENCES auth.users(id);
UPDATE applications a SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = a.member_id
);
ALTER TABLE applications DROP COLUMN member_id;
ALTER TABLE applications ALTER COLUMN user_id SET NOT NULL;

-- Also update referred_by_member_id
ALTER TABLE applications ADD COLUMN referred_by_user_id UUID REFERENCES auth.users(id);
UPDATE applications a SET referred_by_user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = a.referred_by_member_id
);
ALTER TABLE applications DROP COLUMN referred_by_member_id;
```

### payments
```sql
ALTER TABLE payments ADD COLUMN user_id UUID REFERENCES auth.users(id);
UPDATE payments p SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = p.member_id
);
ALTER TABLE payments DROP COLUMN member_id;
-- Note: user_id can be null for unmatched payments
```

### shift_signups
```sql
ALTER TABLE shift_signups ADD COLUMN user_id UUID REFERENCES auth.users(id);
UPDATE shift_signups s SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = s.member_id
);
ALTER TABLE shift_signups DROP COLUMN member_id;
ALTER TABLE shift_signups ALTER COLUMN user_id SET NOT NULL;

-- Also update signed_up_by
ALTER TABLE shift_signups ADD COLUMN signed_up_by_user_id UUID REFERENCES auth.users(id);
UPDATE shift_signups s SET signed_up_by_user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = s.signed_up_by
);
ALTER TABLE shift_signups DROP COLUMN signed_up_by;
```

### document_signatures
```sql
ALTER TABLE document_signatures ADD COLUMN user_id UUID REFERENCES auth.users(id);
UPDATE document_signatures d SET user_id = (
  SELECT auth_user_id FROM members m WHERE m.id = d.member_id
);
ALTER TABLE document_signatures DROP COLUMN member_id;
ALTER TABLE document_signatures ALTER COLUMN user_id SET NOT NULL;
```

---

## Data Migration

### Migrate members → profiles
```sql
INSERT INTO profiles (
  id, name, email, phone, birthday, dietary_restrictions, emergency_contact,
  tshirt_size, profile_photo_path, referral_code, role, status,
  arrival_date, departure_date, build_arrival_date,
  is_build_week, is_strike, is_attending_this_year,
  cook_or_clean_preference, has_epipen, year_joined, years_attended,
  created_at, updated_at
)
SELECT
  auth_user_id, name, email, phone, birthday, dietary_restrictions, emergency_contact,
  tshirt_size, profile_photo_path, referral_code, role, status,
  arrival_date, departure_date, build_arrival_date,
  is_build_week, is_strike, is_attending_this_year,
  cook_or_clean_preference, has_epipen, year_joined, years_attended,
  created_at, updated_at
FROM members
WHERE auth_user_id IS NOT NULL;
```

### Migrate fee assignments
```sql
INSERT INTO fee_assignments (user_id, year, fee_tier_id)
SELECT auth_user_id, COALESCE(year_joined, EXTRACT(YEAR FROM created_at)::INT), fee_tier_id
FROM members
WHERE auth_user_id IS NOT NULL AND fee_tier_id IS NOT NULL;
```

### Migrate discount assignments
```sql
INSERT INTO discounts_applied (user_id, year, discount_code_id)
SELECT auth_user_id, COALESCE(year_joined, EXTRACT(YEAR FROM created_at)::INT), discount_code_id
FROM members
WHERE auth_user_id IS NOT NULL AND discount_code_id IS NOT NULL;
```

### Handle orphan members (no auth_user_id)
```sql
-- Option 1: Log them for manual review
SELECT id, name, email, created_at
FROM members
WHERE auth_user_id IS NULL;

-- Option 2: Create auth users for them (if needed)
-- This requires Supabase Admin API, not raw SQL
```

---

## Anonymous Auth Flow

### Enable in Supabase Dashboard
1. Go to Authentication → Providers
2. Enable "Anonymous Sign-ins"

### Application Flow
```typescript
// 1. User lands on /apply
const { data: { session } } = await supabase.auth.getSession();

if (!session) {
  // Sign in anonymously - creates real auth user
  await supabase.auth.signInAnonymously();
  // Profile auto-created by trigger
}

// 2. User fills form (name, basic info)
// Autosave works - profile exists

// 3. Verification step - convert anonymous to permanent
// Email (required)
await supabase.auth.updateUser({ email: 'user@example.com' });
// User receives OTP, enters it
await supabase.auth.verifyOtp({
  email: 'user@example.com',
  token: '123456',
  type: 'email_change'
});

// Phone (optional)
await supabase.auth.updateUser({ phone: '+1234567890' });
// User receives SMS OTP
await supabase.auth.verifyOtp({
  phone: '+1234567890',
  token: '654321',
  type: 'phone_change'
});

// 4. User is now permanent, submit application
```

### RLS for Anonymous Users
```sql
-- Profiles: users can only see/edit their own
CREATE POLICY "Users can view own profile"
  ON profiles FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON profiles FOR UPDATE
  USING (auth.uid() = id);

-- Applications: users can only see/edit their own
CREATE POLICY "Users can manage own applications"
  ON applications FOR ALL
  USING (auth.uid() = user_id);

-- Anonymous users can do everything permanent users can
-- The is_anonymous claim can be used if we want to restrict:
CREATE POLICY "Only permanent users can sign up for shifts"
  ON shift_signups FOR INSERT
  WITH CHECK (
    NOT (auth.jwt()->>'is_anonymous')::boolean
  );
```

---

## Code Changes Required

### Files to Update
All files referencing `member_id` or `members` table:

**Server Actions:**
- `src/app/(portal)/admin/applications/actions.ts`
- `src/app/(portal)/admin/members/actions.ts` → rename to `profiles`
- `src/app/(portal)/admin/payments/actions.ts`
- `src/app/(portal)/admin/shifts/actions.ts`
- `src/app/(public)/apply/actions.ts`
- `src/app/(portal)/member/*/actions.ts` (all member routes)

**Pages:**
- All admin pages querying members
- All member portal pages
- Apply flow pages

**Types:**
- `src/types/database.ts` - regenerate from schema

**Components:**
- Any component referencing member data

### Search Pattern
```bash
# Find all files to update
grep -r "member_id\|members\." src/ --include="*.ts" --include="*.tsx"
```

---

## Migration Order

1. **Backup production database**
2. Create new tables (profiles, fee_assignments, discounts_applied)
3. Create trigger for auto-profile creation
4. Migrate data: members → profiles
5. Migrate data: fee_tier_id → fee_assignments
6. Migrate data: discount_code_id → discounts_applied
7. Add user_id columns to all tables
8. Migrate FK data (member_id → user_id)
9. Drop old member_id columns
10. Drop members table
11. Create payment calculation functions and view
12. Update RLS policies
13. Deploy code changes
14. Enable anonymous auth in Supabase dashboard
15. Test full flow

---

## Rollback Plan

Keep the `members` table for 30 days after migration:
```sql
ALTER TABLE members RENAME TO members_backup;
```

If issues arise, restore from backup and revert code.

---

## Testing Checklist

- [ ] New user signup creates profile automatically
- [ ] Anonymous sign-in works and creates profile
- [ ] Anonymous → permanent conversion (email OTP)
- [ ] Phone verification (optional)
- [ ] Application submission with new schema
- [ ] Payment tracking calculates correctly
- [ ] Admin can view all applications
- [ ] Admin can manage members (now profiles)
- [ ] Shift signups work
- [ ] Document signatures work
- [ ] RLS policies enforce correctly
