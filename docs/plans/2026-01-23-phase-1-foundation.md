# Phase 1: Foundation & Setup Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Set up the project foundation with Next.js 16 template, Supabase local development, and initial database migrations.

**Architecture:** Clone the shadcn admin dashboard template, integrate Supabase for database and auth, create timestamped migrations for all core tables following the schema in the design document.

**Tech Stack:** Next.js 16.1, React 19.2, TypeScript 5.9, Tailwind CSS 4.x, shadcn/ui, Supabase CLI 2.72.x, pnpm 10.x, Docker

---

## Task 1: Clone Template & Clean Up

**Files:**
- Delete: `src/app/(dashboard)/` (demo dashboards)
- Delete: `src/app/examples/` (if exists)
- Modify: `package.json` (update name, description)

**Step 1: Clone the template into a temp directory and copy files**

```bash
cd /Volumes/DevDrive/repos
git clone https://github.com/arhamkhnz/next-shadcn-admin-dashboard.git waffles-temp
cp -r waffles-temp/* waffles-admin-app/
cp waffles-temp/.* waffles-admin-app/ 2>/dev/null || true
rm -rf waffles-temp
```

**Step 2: Remove template's git history (keep our commits)**

```bash
cd /Volumes/DevDrive/repos/waffles-admin-app
rm -rf .git
git init
git branch -m main
```

**Step 3: Update package.json**

Open `package.json` and update:
```json
{
  "name": "waffles-admin-app",
  "description": "Waffles & House Membership Portal",
  "version": "0.1.0"
}
```

**Step 4: Install dependencies**

```bash
pnpm install
```

Expected: Dependencies install successfully

**Step 5: Verify dev server starts**

```bash
pnpm dev
```

Expected: Server starts at http://localhost:3000

**Step 6: Commit**

```bash
git add -A
git commit -m "feat: initialize project from shadcn admin template

- Clone next-shadcn-admin-dashboard template
- Update package.json with project details
- Preserve existing design documentation

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 2: Set Up Supabase Local Development

**Files:**
- Create: `supabase/config.toml`
- Create: `.env.local`
- Create: `.env.example`

**Step 1: Initialize Supabase**

```bash
cd /Volumes/DevDrive/repos/waffles-admin-app
supabase init
```

Expected: Creates `supabase/` directory with `config.toml`

**Step 2: Update supabase/config.toml**

Modify the generated `supabase/config.toml`:
```toml
[api]
enabled = true
port = 54321
schemas = ["public", "graphql_public"]
extra_search_path = ["public", "extensions"]
max_rows = 1000

[db]
port = 54322
shadow_port = 54320
major_version = 15

[studio]
enabled = true
port = 54323
api_url = "http://localhost"

[auth]
enabled = true
site_url = "http://localhost:3000"
additional_redirect_urls = ["http://localhost:3000/auth/callback"]
jwt_expiry = 3600
enable_signup = true

[auth.email]
enable_signup = true
double_confirm_changes = false
enable_confirmations = true

[auth.external.google]
enabled = false

[storage]
enabled = true
file_size_limit = "50MiB"
```

**Step 3: Create .env.example**

```bash
cat > .env.example << 'EOF'
# Supabase
NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# App
NEXT_PUBLIC_APP_URL=http://localhost:3000

# External Services (add when ready)
# GIVEBUTTER_WEBHOOK_SECRET=
# CALCOM_WEBHOOK_SECRET=
# RESEND_API_KEY=
EOF
```

**Step 4: Start Supabase locally**

```bash
supabase start
```

Expected: Docker containers start, outputs connection details including anon key and service role key

**Step 5: Create .env.local with actual keys**

Copy the keys from `supabase start` output:
```bash
cat > .env.local << 'EOF'
NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<paste-anon-key-from-output>
SUPABASE_SERVICE_ROLE_KEY=<paste-service-role-key-from-output>
NEXT_PUBLIC_APP_URL=http://localhost:3000
EOF
```

**Step 6: Add .env.local to .gitignore**

Verify `.gitignore` includes:
```
.env.local
.env*.local
```

**Step 7: Commit**

```bash
git add supabase/config.toml .env.example .gitignore
git commit -m "feat: configure Supabase local development

- Initialize Supabase with config.toml
- Add environment variable template
- Configure auth settings for magic links

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 3: Install Supabase Client Libraries

**Files:**
- Modify: `package.json`
- Create: `src/lib/supabase/client.ts`
- Create: `src/lib/supabase/server.ts`
- Create: `src/lib/supabase/middleware.ts`
- Create: `src/types/database.ts`

**Step 1: Install Supabase packages**

```bash
pnpm add @supabase/supabase-js @supabase/ssr
```

**Step 2: Create browser client**

Create `src/lib/supabase/client.ts`:
```typescript
import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/types/database'

export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}
```

**Step 3: Create server client**

Create `src/lib/supabase/server.ts`:
```typescript
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { Database } from '@/types/database'

export async function createClient() {
  const cookieStore = await cookies()

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // Called from Server Component
          }
        },
      },
    }
  )
}
```

**Step 4: Create middleware helper**

Create `src/lib/supabase/middleware.ts`:
```typescript
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from '@/types/database'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Define protected routes
  const protectedRoutes = ['/admin', '/member']
  const isProtectedRoute = protectedRoutes.some((route) =>
    request.nextUrl.pathname.startsWith(route)
  )

  if (isProtectedRoute && !user) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
```

**Step 5: Create placeholder database types**

Create `src/types/database.ts`:
```typescript
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      // Will be generated by Supabase CLI after migrations
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
  }
}
```

**Step 6: Create index export**

Create `src/lib/supabase/index.ts`:
```typescript
export { createClient } from './client'
export { createClient as createServerClient } from './server'
export { updateSession } from './middleware'
```

**Step 7: Verify TypeScript compiles**

```bash
pnpm tsc --noEmit
```

Expected: No errors

**Step 8: Commit**

```bash
git add -A
git commit -m "feat: add Supabase client libraries

- Browser client for client components
- Server client for RSC and server actions
- Middleware helper for session management
- Placeholder database types

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 4: Create Core Database Migrations

**Files:**
- Create: `supabase/migrations/00001_create_fee_tiers.sql`
- Create: `supabase/migrations/00002_create_pricing_windows.sql`
- Create: `supabase/migrations/00003_create_discount_codes.sql`
- Create: `supabase/migrations/00004_create_pods.sql`
- Create: `supabase/migrations/00005_create_members.sql`

**Step 1: Create fee_tiers migration**

Create `supabase/migrations/00001_create_fee_tiers.sql`:
```sql
-- Fee tiers: admin-configurable membership pricing
CREATE TABLE fee_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  year INT NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(name, year)
);

-- Seed default tiers for 2026
INSERT INTO fee_tiers (name, display_name, amount, year) VALUES
  ('base', 'Base Dues', 995.00, 2026),
  ('rv_30amp', '30 Amp RV', 1500.00, 2026),
  ('rv_50amp', '50 Amp RV', 1800.00, 2026);

-- Updated at trigger
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fee_tiers_updated_at
  BEFORE UPDATE ON fee_tiers
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();
```

**Step 2: Create pricing_windows migration**

Create `supabase/migrations/00002_create_pricing_windows.sql`:
```sql
-- Pricing windows: time-based pricing (early bird, regular, late)
CREATE TABLE pricing_windows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fee_tier_id UUID REFERENCES fee_tiers(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  base_amount DECIMAL(10,2) NOT NULL,
  min_amount DECIMAL(10,2),
  max_amount DECIMAL(10,2),
  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER pricing_windows_updated_at
  BEFORE UPDATE ON pricing_windows
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- Index for querying active windows
CREATE INDEX idx_pricing_windows_dates ON pricing_windows(year, starts_at, ends_at);
```

**Step 3: Create discount_codes migration**

Create `supabase/migrations/00003_create_discount_codes.sql`:
```sql
-- Discount codes: promotional and scholarship codes
CREATE TABLE discount_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('fixed', 'percent', 'set_price')),
  discount_value DECIMAL(10,2) NOT NULL,
  applies_to TEXT[],
  max_uses INT,
  current_uses INT DEFAULT 0,
  valid_from TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  year INT NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER discount_codes_updated_at
  BEFORE UPDATE ON discount_codes
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- Index for code lookup
CREATE INDEX idx_discount_codes_code ON discount_codes(code) WHERE is_active = true;
```

**Step 4: Create pods migration**

Create `supabase/migrations/00004_create_pods.sql`:
```sql
-- Pods: groups of shelters for neighbor coordination
CREATE TABLE pods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER pods_updated_at
  BEFORE UPDATE ON pods
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_pods_year ON pods(year);
```

**Step 5: Create members migration**

Create `supabase/migrations/00005_create_members.sql`:
```sql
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
```

**Step 6: Run migrations**

```bash
supabase db reset
```

Expected: All migrations run successfully

**Step 7: Verify tables created**

```bash
supabase db lint
```

Expected: No errors

**Step 8: Commit**

```bash
git add supabase/migrations/
git commit -m "feat: add core database migrations (1-5)

- fee_tiers: admin-configurable pricing
- pricing_windows: time-based pricing tiers
- discount_codes: promotional codes
- pods: shelter groupings
- members: core member records with auto-generated referral codes

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 5: Create Remaining Database Migrations

**Files:**
- Create: `supabase/migrations/00006_create_applications.sql`
- Create: `supabase/migrations/00007_create_payments.sql`
- Create: `supabase/migrations/00008_create_shelters.sql`
- Create: `supabase/migrations/00009_create_shelter_assignments.sql`
- Create: `supabase/migrations/00010_create_shifts.sql`

**Step 1: Create applications migration**

Create `supabase/migrations/00006_create_applications.sql`:
```sql
-- Applications: application submissions and tracking
CREATE TABLE applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  year INT NOT NULL,

  -- Application responses
  why_join TEXT,
  burning_man_experience TEXT,
  referred_by_member_id UUID REFERENCES members(id),

  -- Status tracking
  status TEXT DEFAULT 'pending' CHECK (status IN (
    'pending', 'invite_sent', 'interview_scheduled', 'interviewed',
    'approved', 'rejected', 'waitlisted'
  )),
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  reviewed_by UUID REFERENCES members(id),
  reviewed_at TIMESTAMPTZ,

  -- Interview
  interview_scheduled_at TIMESTAMPTZ,
  interviewer_notes JSONB DEFAULT '[]',

  -- Decision
  decision TEXT CHECK (decision IN ('approved', 'rejected', 'waitlisted')),
  decision_made_by UUID REFERENCES members(id),
  decision_made_at TIMESTAMPTZ,
  rejection_reason TEXT,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  UNIQUE(member_id, year)
);

CREATE TRIGGER applications_updated_at
  BEFORE UPDATE ON applications
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_applications_member ON applications(member_id);
CREATE INDEX idx_applications_year_status ON applications(year, status);
CREATE INDEX idx_applications_referred_by ON applications(referred_by_member_id);
```

**Step 2: Create payments migration**

Create `supabase/migrations/00007_create_payments.sql`:
```sql
-- Payments: payment records from Givebutter webhooks
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members(id) ON DELETE SET NULL,
  givebutter_transaction_id TEXT UNIQUE,
  amount DECIMAL(10,2) NOT NULL,
  payment_method TEXT,
  payment_status TEXT DEFAULT 'pending' CHECK (payment_status IN ('pending', 'succeeded', 'failed', 'refunded')),
  payment_date TIMESTAMPTZ,
  raw_webhook_data JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_payments_member ON payments(member_id);
CREATE INDEX idx_payments_transaction ON payments(givebutter_transaction_id);
CREATE INDEX idx_payments_date ON payments(payment_date);
```

**Step 3: Create shelters migration**

Create `supabase/migrations/00008_create_shelters.sql`:
```sql
-- Shelters: member-owned shelters with RV specifications
CREATE TABLE shelters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  pod_id UUID REFERENCES pods(id) ON DELETE SET NULL,

  -- Basic info
  name TEXT,
  shelter_type TEXT NOT NULL CHECK (shelter_type IN ('rv', 'shiftpod', 'tent', 'hexayurt', 'other')),

  -- RV-specific
  rv_length_ft INT,
  rv_amperage INT CHECK (rv_amperage IN (30, 50)),

  -- Capacity
  max_occupants INT DEFAULT 1,

  -- Placement (Phase 2)
  map_x INT,
  map_y INT,

  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER shelters_updated_at
  BEFORE UPDATE ON shelters
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_shelters_owner ON shelters(owner_member_id);
CREATE INDEX idx_shelters_pod ON shelters(pod_id);
CREATE INDEX idx_shelters_year ON shelters(year);
```

**Step 4: Create shelter_assignments migration**

Create `supabase/migrations/00009_create_shelter_assignments.sql`:
```sql
-- Shelter assignments: member-to-shelter assignments
CREATE TABLE shelter_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shelter_id UUID REFERENCES shelters(id) ON DELETE CASCADE NOT NULL,
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  is_owner BOOLEAN DEFAULT false,
  status TEXT DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(shelter_id, member_id)
);

CREATE TRIGGER shelter_assignments_updated_at
  BEFORE UPDATE ON shelter_assignments
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_shelter_assignments_shelter ON shelter_assignments(shelter_id);
CREATE INDEX idx_shelter_assignments_member ON shelter_assignments(member_id);
```

**Step 5: Create shifts migration**

Create `supabase/migrations/00010_create_shifts.sql`:
```sql
-- Shift types
CREATE TABLE shift_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  duration_hours DECIMAL(4,2) DEFAULT 3,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed default shift types
INSERT INTO shift_types (name, description, duration_hours) VALUES
  ('Waffle/Bartending', 'Public-facing waffle and bar service', 3),
  ('Cook', 'Meal preparation', 4),
  ('Clean/Serve', 'Post-meal cleanup and serving', 3),
  ('Camp Shift', 'General camp duties', 2);

-- Shifts: individual shift slots
CREATE TABLE shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_type_id UUID REFERENCES shift_types(id) ON DELETE CASCADE NOT NULL,
  shift_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  max_slots INT DEFAULT 6,
  notes TEXT,
  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER shifts_updated_at
  BEFORE UPDATE ON shifts
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_shifts_date ON shifts(shift_date);
CREATE INDEX idx_shifts_year ON shifts(year);

-- Shift signups
CREATE TABLE shift_signups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID REFERENCES shifts(id) ON DELETE CASCADE NOT NULL,
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  signed_up_by UUID REFERENCES members(id),
  status TEXT DEFAULT 'signed_up' CHECK (status IN ('signed_up', 'confirmed', 'completed', 'no_show')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(shift_id, member_id)
);

CREATE TRIGGER shift_signups_updated_at
  BEFORE UPDATE ON shift_signups
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_shift_signups_shift ON shift_signups(shift_id);
CREATE INDEX idx_shift_signups_member ON shift_signups(member_id);
```

**Step 6: Run migrations**

```bash
supabase db reset
```

Expected: All migrations run successfully

**Step 7: Commit**

```bash
git add supabase/migrations/
git commit -m "feat: add database migrations (6-10)

- applications: application tracking with referrals
- payments: Givebutter webhook storage
- shelters: member-owned with RV specs
- shelter_assignments: member-to-shelter join
- shifts: shift types, slots, and signups

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 6: Create Final Database Migrations

**Files:**
- Create: `supabase/migrations/00011_create_documents.sql`
- Create: `supabase/migrations/00012_create_important_dates.sql`
- Create: `supabase/migrations/00013_create_camp_history.sql`
- Create: `supabase/migrations/00014_create_email_tables.sql`
- Create: `supabase/migrations/00015_create_webhook_logs.sql`

**Step 1: Create documents migration**

Create `supabase/migrations/00011_create_documents.sql`:
```sql
-- Documents: camp documents and required signatures
CREATE TABLE documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  file_path TEXT,
  document_type TEXT NOT NULL CHECK (document_type IN ('required', 'resource')),
  deadline DATE,
  year INT NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER documents_updated_at
  BEFORE UPDATE ON documents
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_documents_year ON documents(year);
CREATE INDEX idx_documents_type ON documents(document_type);

-- Document signatures
CREATE TABLE document_signatures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID REFERENCES documents(id) ON DELETE CASCADE NOT NULL,
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  signed_at TIMESTAMPTZ DEFAULT NOW(),
  ip_address TEXT,
  UNIQUE(document_id, member_id)
);

CREATE INDEX idx_document_signatures_document ON document_signatures(document_id);
CREATE INDEX idx_document_signatures_member ON document_signatures(member_id);

-- Document reminders
CREATE TABLE document_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID REFERENCES documents(id) ON DELETE CASCADE NOT NULL,
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  reminder_type TEXT NOT NULL CHECK (reminder_type IN ('initial', '7day', '3day', '1day', 'overdue')),
  sent_at TIMESTAMPTZ DEFAULT NOW(),
  opened_at TIMESTAMPTZ
);

CREATE INDEX idx_document_reminders_document ON document_reminders(document_id);
CREATE INDEX idx_document_reminders_member ON document_reminders(member_id);
```

**Step 2: Create important_dates migration**

Create `supabase/migrations/00012_create_important_dates.sql`:
```sql
-- Important dates: admin-managed timeline
CREATE TABLE important_dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  date DATE NOT NULL,
  category TEXT CHECK (category IN ('dues', 'documents', 'tickets', 'event', 'other')),
  is_visible BOOLEAN DEFAULT true,
  year INT NOT NULL,
  notify_days_before INT[],
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER important_dates_updated_at
  BEFORE UPDATE ON important_dates
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_important_dates_year ON important_dates(year);
CREATE INDEX idx_important_dates_date ON important_dates(date);
```

**Step 3: Create camp_history migration**

Create `supabase/migrations/00013_create_camp_history.sql`:
```sql
-- Camp history: previous camps members have been part of
CREATE TABLE camp_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  camp_name TEXT NOT NULL,
  bm_camp_id TEXT,
  years INT[] NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER camp_history_updated_at
  BEFORE UPDATE ON camp_history
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_camp_history_member ON camp_history(member_id);
```

**Step 4: Create email_tables migration**

Create `supabase/migrations/00014_create_email_tables.sql`:
```sql
-- Email broadcasts: admin-sent broadcast emails
CREATE TABLE email_broadcasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  filter_criteria JSONB,
  sent_by UUID REFERENCES members(id),
  sent_at TIMESTAMPTZ,
  recipient_count INT,
  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_email_broadcasts_year ON email_broadcasts(year);
CREATE INDEX idx_email_broadcasts_sent_at ON email_broadcasts(sent_at);

-- Email logs: all sent emails for tracking
CREATE TABLE email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members(id) ON DELETE SET NULL,
  email_type TEXT NOT NULL,
  broadcast_id UUID REFERENCES email_broadcasts(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  sent_at TIMESTAMPTZ DEFAULT NOW(),
  opened_at TIMESTAMPTZ,
  clicked_at TIMESTAMPTZ
);

CREATE INDEX idx_email_logs_member ON email_logs(member_id);
CREATE INDEX idx_email_logs_type ON email_logs(email_type);
CREATE INDEX idx_email_logs_sent_at ON email_logs(sent_at);
```

**Step 5: Create webhook_logs migration**

Create `supabase/migrations/00015_create_webhook_logs.sql`:
```sql
-- Webhook logs: immutable webhook payload storage
CREATE TABLE webhook_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (provider IN ('givebutter', 'calcom')),
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ,
  processing_status TEXT DEFAULT 'pending' CHECK (processing_status IN ('pending', 'processed', 'failed')),
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_webhook_logs_provider ON webhook_logs(provider);
CREATE INDEX idx_webhook_logs_status ON webhook_logs(processing_status);
CREATE INDEX idx_webhook_logs_created ON webhook_logs(created_at);
```

**Step 6: Run migrations**

```bash
supabase db reset
```

Expected: All 15 migrations run successfully

**Step 7: Commit**

```bash
git add supabase/migrations/
git commit -m "feat: add database migrations (11-15)

- documents: required signatures and resources
- important_dates: admin-managed timeline
- camp_history: previous camp tracking
- email_tables: broadcasts and logs
- webhook_logs: immutable payload storage

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 7: Create RLS Policies

**Files:**
- Create: `supabase/migrations/00016_create_rls_policies.sql`

**Step 1: Create RLS policies migration**

Create `supabase/migrations/00016_create_rls_policies.sql`:
```sql
-- Enable RLS on all tables
ALTER TABLE fee_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE pricing_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE discount_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE pods ENABLE ROW LEVEL SECURITY;
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE shelters ENABLE ROW LEVEL SECURITY;
ALTER TABLE shelter_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_signups ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE important_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE camp_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_logs ENABLE ROW LEVEL SECURITY;

-- Helper function to get current member
CREATE OR REPLACE FUNCTION get_current_member_id()
RETURNS UUID AS $$
  SELECT id FROM members WHERE auth_user_id = auth.uid()
$$ LANGUAGE sql SECURITY DEFINER;

-- Helper function to check if current user is admin
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM members
    WHERE auth_user_id = auth.uid()
    AND role = 'admin'
  )
$$ LANGUAGE sql SECURITY DEFINER;

-- Fee tiers: read-only for all, write for admins
CREATE POLICY "fee_tiers_read" ON fee_tiers FOR SELECT USING (true);
CREATE POLICY "fee_tiers_admin" ON fee_tiers FOR ALL USING (is_admin());

-- Pricing windows: read-only for all, write for admins
CREATE POLICY "pricing_windows_read" ON pricing_windows FOR SELECT USING (true);
CREATE POLICY "pricing_windows_admin" ON pricing_windows FOR ALL USING (is_admin());

-- Discount codes: only admins can see codes
CREATE POLICY "discount_codes_admin" ON discount_codes FOR ALL USING (is_admin());

-- Pods: read for authenticated, write for admins
CREATE POLICY "pods_read" ON pods FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "pods_admin" ON pods FOR ALL USING (is_admin());

-- Members: users can read/update own, admins can do all
CREATE POLICY "members_read_own" ON members FOR SELECT
  USING (auth_user_id = auth.uid() OR is_admin());
CREATE POLICY "members_update_own" ON members FOR UPDATE
  USING (auth_user_id = auth.uid())
  WITH CHECK (auth_user_id = auth.uid());
CREATE POLICY "members_admin" ON members FOR ALL USING (is_admin());
CREATE POLICY "members_insert" ON members FOR INSERT WITH CHECK (true);

-- Applications: users can read/update own, admins can do all
CREATE POLICY "applications_read_own" ON applications FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "applications_insert_own" ON applications FOR INSERT
  WITH CHECK (member_id = get_current_member_id());
CREATE POLICY "applications_admin" ON applications FOR ALL USING (is_admin());

-- Payments: users can read own, admins can do all
CREATE POLICY "payments_read_own" ON payments FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "payments_admin" ON payments FOR ALL USING (is_admin());

-- Shelters: read for authenticated, owners can update own, admins can do all
CREATE POLICY "shelters_read" ON shelters FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "shelters_owner" ON shelters FOR UPDATE
  USING (owner_member_id = get_current_member_id());
CREATE POLICY "shelters_insert" ON shelters FOR INSERT
  WITH CHECK (owner_member_id = get_current_member_id() OR is_admin());
CREATE POLICY "shelters_admin" ON shelters FOR ALL USING (is_admin());

-- Shelter assignments: read for authenticated, write for admins and shelter owners
CREATE POLICY "shelter_assignments_read" ON shelter_assignments FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "shelter_assignments_admin" ON shelter_assignments FOR ALL USING (is_admin());

-- Shift types: read for all
CREATE POLICY "shift_types_read" ON shift_types FOR SELECT USING (true);
CREATE POLICY "shift_types_admin" ON shift_types FOR ALL USING (is_admin());

-- Shifts: read for authenticated, write for admins
CREATE POLICY "shifts_read" ON shifts FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "shifts_admin" ON shifts FOR ALL USING (is_admin());

-- Shift signups: users can manage own, admins can do all
CREATE POLICY "shift_signups_read" ON shift_signups FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "shift_signups_own" ON shift_signups FOR INSERT
  WITH CHECK (member_id = get_current_member_id());
CREATE POLICY "shift_signups_delete_own" ON shift_signups FOR DELETE
  USING (member_id = get_current_member_id());
CREATE POLICY "shift_signups_admin" ON shift_signups FOR ALL USING (is_admin());

-- Documents: read for authenticated, write for admins
CREATE POLICY "documents_read" ON documents FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "documents_admin" ON documents FOR ALL USING (is_admin());

-- Document signatures: users can read/create own
CREATE POLICY "document_signatures_read" ON document_signatures FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "document_signatures_insert" ON document_signatures FOR INSERT
  WITH CHECK (member_id = get_current_member_id());
CREATE POLICY "document_signatures_admin" ON document_signatures FOR ALL USING (is_admin());

-- Document reminders: admins only
CREATE POLICY "document_reminders_admin" ON document_reminders FOR ALL USING (is_admin());

-- Important dates: read for authenticated, write for admins
CREATE POLICY "important_dates_read" ON important_dates FOR SELECT
  USING (auth.uid() IS NOT NULL AND is_visible = true);
CREATE POLICY "important_dates_admin" ON important_dates FOR ALL USING (is_admin());

-- Camp history: users can manage own
CREATE POLICY "camp_history_read" ON camp_history FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "camp_history_own" ON camp_history FOR ALL
  USING (member_id = get_current_member_id());
CREATE POLICY "camp_history_admin" ON camp_history FOR ALL USING (is_admin());

-- Email broadcasts: admins only
CREATE POLICY "email_broadcasts_admin" ON email_broadcasts FOR ALL USING (is_admin());

-- Email logs: users can read own, admins can do all
CREATE POLICY "email_logs_read_own" ON email_logs FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "email_logs_admin" ON email_logs FOR ALL USING (is_admin());

-- Webhook logs: admins only
CREATE POLICY "webhook_logs_admin" ON webhook_logs FOR ALL USING (is_admin());
```

**Step 2: Run migrations**

```bash
supabase db reset
```

Expected: All migrations including RLS policies run successfully

**Step 3: Commit**

```bash
git add supabase/migrations/
git commit -m "feat: add Row Level Security policies

- Enable RLS on all tables
- Helper functions for current member and admin check
- Policies for member self-service
- Admin override policies

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 8: Generate TypeScript Types

**Files:**
- Modify: `src/types/database.ts`
- Modify: `package.json` (add script)

**Step 1: Add type generation script to package.json**

Add to `package.json` scripts:
```json
{
  "scripts": {
    "db:types": "supabase gen types typescript --local > src/types/database.ts"
  }
}
```

**Step 2: Generate types**

```bash
pnpm db:types
```

Expected: `src/types/database.ts` is updated with full schema types

**Step 3: Verify types compile**

```bash
pnpm tsc --noEmit
```

Expected: No errors

**Step 4: Commit**

```bash
git add src/types/database.ts package.json
git commit -m "feat: generate TypeScript types from database schema

- Add db:types script
- Generate types from local Supabase

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 9: Create Seed Data

**Files:**
- Create: `supabase/seed.sql`

**Step 1: Create seed file**

Create `supabase/seed.sql`:
```sql
-- Seed data for local development

-- Test admin user (create in Supabase dashboard or via API first)
-- Then update this ID after creating the auth user

-- Pricing windows for 2026
INSERT INTO pricing_windows (fee_tier_id, name, starts_at, ends_at, base_amount, min_amount, max_amount, year)
SELECT
  ft.id,
  'Early Bird',
  '2026-01-01 00:00:00+00',
  '2026-01-31 23:59:59+00',
  CASE ft.name
    WHEN 'base' THEN 895.00
    WHEN 'rv_30amp' THEN 1400.00
    WHEN 'rv_50amp' THEN 1700.00
  END,
  CASE ft.name WHEN 'base' THEN 795.00 ELSE NULL END,
  CASE ft.name WHEN 'base' THEN 1095.00 ELSE NULL END,
  2026
FROM fee_tiers ft WHERE ft.year = 2026;

INSERT INTO pricing_windows (fee_tier_id, name, starts_at, ends_at, base_amount, year)
SELECT
  ft.id,
  'Regular',
  '2026-02-01 00:00:00+00',
  '2026-04-15 23:59:59+00',
  ft.amount,
  2026
FROM fee_tiers ft WHERE ft.year = 2026;

INSERT INTO pricing_windows (fee_tier_id, name, starts_at, ends_at, base_amount, year)
SELECT
  ft.id,
  'Late',
  '2026-04-16 00:00:00+00',
  '2026-08-01 23:59:59+00',
  CASE ft.name
    WHEN 'base' THEN 1095.00
    WHEN 'rv_30amp' THEN 1600.00
    WHEN 'rv_50amp' THEN 1900.00
  END,
  2026
FROM fee_tiers ft WHERE ft.year = 2026;

-- Sample discount codes
INSERT INTO discount_codes (code, description, discount_type, discount_value, year) VALUES
  ('BUILDER50', 'Build week volunteer discount', 'fixed', 50.00, 2026),
  ('RETURNING25', 'Returning member discount', 'percent', 25.00, 2026),
  ('SCHOLARSHIP', 'Full scholarship', 'set_price', 0.00, 2026);

-- Sample important dates
INSERT INTO important_dates (title, description, date, category, year, notify_days_before) VALUES
  ('Early Bird Ends', 'Last day for early bird pricing', '2026-01-31', 'dues', 2026, ARRAY[7, 3, 1]),
  ('Waiver Deadline', 'All waivers must be signed', '2026-02-15', 'documents', 2026, ARRAY[7, 3, 1]),
  ('Ticket Request Opens', 'Camp ticket allocation begins', '2026-03-01', 'tickets', 2026, ARRAY[7, 1]),
  ('Final Dues Deadline', 'Last day to pay dues', '2026-04-15', 'dues', 2026, ARRAY[14, 7, 3, 1]),
  ('Build Week Starts', 'Early arrival for build crew', '2026-08-23', 'event', 2026, ARRAY[30, 14, 7]),
  ('Gate Opens', 'Burning Man begins!', '2026-08-30', 'event', 2026, ARRAY[30, 14, 7, 1]);

-- Sample pods
INSERT INTO pods (name, description, year) VALUES
  ('Sunset Pod', 'West-facing RVs and shiftpods', 2026),
  ('Build Crew', 'Early arrivers and infrastructure team', 2026),
  ('Kitchen Adjacent', 'Close to kitchen for food crew', 2026);

-- Sample documents
INSERT INTO documents (name, description, document_type, deadline, year) VALUES
  ('Liability Waiver 2026', 'Required liability and release waiver', 'required', '2026-02-15', 2026),
  ('Code of Conduct', 'Camp code of conduct agreement', 'required', '2026-02-15', 2026),
  ('Photo Release', 'Permission to use photos', 'required', '2026-02-15', 2026),
  ('Survival Guide 2026', 'Essential camp information', 'resource', NULL, 2026),
  ('Kitchen Protocols', 'Food safety and kitchen procedures', 'resource', NULL, 2026),
  ('Shift Responsibilities', 'What to expect during your shifts', 'resource', NULL, 2026);
```

**Step 2: Update config to use seed**

Verify `supabase/config.toml` includes:
```toml
[db]
# ... existing config ...

[db.seed]
enabled = true
sql_paths = ["./seed.sql"]
```

**Step 3: Reset with seed data**

```bash
supabase db reset
```

Expected: Database reset with seed data

**Step 4: Commit**

```bash
git add supabase/seed.sql supabase/config.toml
git commit -m "feat: add seed data for development

- Pricing windows for 2026
- Sample discount codes
- Important dates
- Pods and documents

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 10: Verify Complete Setup

**Step 1: Full reset and verify**

```bash
supabase db reset
```

Expected: All migrations and seed data run successfully

**Step 2: Check Supabase Studio**

Open http://localhost:54323 and verify:
- All tables exist
- Seed data is populated
- RLS policies are in place

**Step 3: Start dev server**

```bash
pnpm dev
```

Expected: Server starts without errors

**Step 4: Run type check**

```bash
pnpm tsc --noEmit
```

Expected: No TypeScript errors

**Step 5: Final commit**

```bash
git add -A
git commit -m "chore: verify complete foundation setup

- All migrations pass
- Seed data loads
- TypeScript compiles
- Dev server runs

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Summary

Phase 1 establishes:
- Next.js 16 project from shadcn template
- Supabase local development with Docker
- 16 database migrations covering all tables
- Row Level Security policies
- TypeScript type generation
- Seed data for development

**Next:** Phase 2 - Auth & Members
