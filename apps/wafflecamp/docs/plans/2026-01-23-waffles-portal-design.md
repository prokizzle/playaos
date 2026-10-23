# Waffles & House Portal — Implementation Design

**Date:** 2026-01-23
**Status:** Approved for implementation

---

## Overview

A membership management portal for Waffles & House, a 120-member Burning Man theme camp. The portal consolidates fragmented Google Sheets workflows into a single application, automating the member lifecycle from application through payment to shift scheduling.

---

## Tech Stack

| Layer | Technology | Version |
|-------|------------|---------|
| Framework | Next.js | 16.1 |
| React | React | 19.2 |
| Language | TypeScript | 5.9 |
| Styling | Tailwind CSS | 4.x |
| Components | shadcn/ui | latest |
| Database | Supabase (PostgreSQL) | latest |
| Migrations | Supabase CLI | 2.72.x |
| Package Manager | pnpm | 10.x |
| Auth | Supabase Auth (magic links) | — |
| Payments | Givebutter (webhooks) | — |
| Scheduling | Cal.com (webhooks) | — |
| Email | Resend | — |
| Hosting | Vercel | — |

**Starting point:** [arhamkhnz/next-shadcn-admin-dashboard](https://github.com/arhamkhnz/next-shadcn-admin-dashboard) template.

---

## Project Structure

```
waffles-admin-app/
├── src/
│   ├── app/
│   │   ├── (auth)/                 # Login, callback, verify
│   │   ├── (portal)/
│   │   │   ├── admin/              # Admin views
│   │   │   ├── member/             # Member dashboard
│   │   │   └── apply/              # Application flow
│   │   ├── api/
│   │   │   └── webhooks/           # Givebutter, Cal.com
│   │   └── layout.tsx
│   ├── components/
│   │   ├── ui/                     # shadcn/ui components
│   │   └── ...
│   ├── lib/
│   │   ├── supabase/
│   │   │   ├── client.ts           # Browser client
│   │   │   ├── server.ts           # Server client
│   │   │   └── middleware.ts       # Auth middleware
│   │   └── ...
│   └── types/
├── supabase/
│   ├── migrations/                 # Timestamped SQL migrations
│   ├── seed.sql                    # Dev seed data
│   └── config.toml
├── .env.local
└── .env.example
```

---

## Database Schema

### Migration Order

```
00001_create_fee_tiers.sql
00002_create_pricing_windows.sql
00003_create_discount_codes.sql
00004_create_pods.sql
00005_create_members.sql
00006_create_applications.sql
00007_create_interviews.sql
00008_create_payments.sql
00009_create_shelters.sql
00010_create_shelter_assignments.sql
00011_create_shifts.sql
00012_create_shift_signups.sql
00013_create_documents.sql
00014_create_document_signatures.sql
00015_create_important_dates.sql
00016_create_camp_history.sql
00017_create_email_tables.sql
00018_create_webhook_logs.sql
00019_create_rls_policies.sql
00020_create_views.sql
```

### Core Tables

#### fee_tiers
Admin-configurable membership fee tiers.

```sql
CREATE TABLE fee_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,                    -- 'base', 'rv_30amp', 'rv_50amp'
  display_name TEXT NOT NULL,            -- 'Base Dues', '30 Amp RV'
  amount DECIMAL(10,2) NOT NULL,
  year INT NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(name, year)
);
```

#### pricing_windows
Time-based pricing (early bird, regular, late).

```sql
CREATE TABLE pricing_windows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fee_tier_id UUID REFERENCES fee_tiers NOT NULL,
  name TEXT NOT NULL,                    -- 'Early Bird', 'Regular', 'Late'
  starts_at TIMESTAMP NOT NULL,
  ends_at TIMESTAMP NOT NULL,
  base_amount DECIMAL(10,2) NOT NULL,
  min_amount DECIMAL(10,2),              -- Sliding scale minimum
  max_amount DECIMAL(10,2),              -- Sliding scale maximum
  year INT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### discount_codes
Promotional and scholarship codes.

```sql
CREATE TABLE discount_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  discount_type TEXT NOT NULL,           -- 'fixed', 'percent', 'set_price'
  discount_value DECIMAL(10,2),
  applies_to TEXT[],                     -- ['base', 'rv_30amp'] or NULL = all
  max_uses INT,
  current_uses INT DEFAULT 0,
  valid_from TIMESTAMP,
  valid_until TIMESTAMP,
  year INT NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### pods
Groups of shelters for neighbor coordination.

```sql
CREATE TABLE pods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,                    -- 'Sunset Pod', 'Build Crew'
  description TEXT,
  year INT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### members
Core member records.

```sql
CREATE TABLE members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID REFERENCES auth.users,

  -- Basic Info
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  emergency_contact TEXT,
  birthday DATE,
  profile_photo_path TEXT,               -- Supabase Storage path

  -- Camp Status
  role TEXT DEFAULT 'applicant',         -- 'applicant', 'member', 'admin'
  status TEXT DEFAULT 'registered',      -- See status values below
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
  cook_or_clean_preference TEXT,

  -- Payment
  fee_tier_id UUID REFERENCES fee_tiers,
  discount_code_id UUID REFERENCES discount_codes,
  amount_owed DECIMAL(10,2),
  amount_paid DECIMAL(10,2) DEFAULT 0,
  payment_status TEXT DEFAULT 'unpaid',  -- 'unpaid', 'partial', 'paid', 'scholarship'

  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
```

**Member status values:**

| Status | Meaning |
|--------|---------|
| `registered` | Account created, not yet applied |
| `pending` | Application submitted, awaiting review |
| `invite_sent` | Admin approved, interview link emailed |
| `interview_scheduled` | Cal.com booking confirmed |
| `approved` | Passed interview, awaiting payment |
| `active` | Dues paid, full member |
| `rejected` | Declined at any stage |
| `inactive` | Lapsed member |

#### applications
Application submissions and tracking.

```sql
CREATE TABLE applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members NOT NULL,
  year INT NOT NULL,

  -- Application responses
  why_join TEXT,
  burning_man_experience TEXT,
  referred_by_member_id UUID REFERENCES members,

  -- Status tracking
  status TEXT DEFAULT 'pending',
  submitted_at TIMESTAMP DEFAULT NOW(),
  reviewed_by UUID REFERENCES members,
  reviewed_at TIMESTAMP,

  -- Interview
  interview_scheduled_at TIMESTAMP,
  interviewer_notes JSONB DEFAULT '[]',  -- [{interviewer, date, note}]

  -- Decision
  decision TEXT,                         -- 'approved', 'rejected', 'waitlisted'
  decision_made_by UUID REFERENCES members,
  decision_made_at TIMESTAMP,
  rejection_reason TEXT,

  created_at TIMESTAMP DEFAULT NOW()
);
```

#### payments
Payment records from Givebutter webhooks.

```sql
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members,
  givebutter_transaction_id TEXT UNIQUE,
  amount DECIMAL(10,2) NOT NULL,
  payment_method TEXT,
  payment_status TEXT,
  payment_date TIMESTAMP,
  raw_webhook_data JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### shelters
Member-owned shelters with RV specifications.

```sql
CREATE TABLE shelters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_member_id UUID REFERENCES members NOT NULL,
  pod_id UUID REFERENCES pods,

  -- Basic info
  name TEXT,                             -- Optional nickname
  shelter_type TEXT NOT NULL,            -- 'rv', 'shiftpod', 'tent', 'hexayurt'

  -- RV-specific
  rv_length_ft INT,
  rv_amperage INT,                       -- 30 or 50

  -- Capacity
  max_occupants INT DEFAULT 1,

  -- Placement (Phase 2)
  map_x INT,
  map_y INT,

  year INT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### shelter_assignments
Member-to-shelter assignments.

```sql
CREATE TABLE shelter_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shelter_id UUID REFERENCES shelters NOT NULL,
  member_id UUID REFERENCES members NOT NULL,
  is_owner BOOLEAN DEFAULT false,
  status TEXT DEFAULT 'confirmed',       -- 'pending', 'confirmed'
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(shelter_id, member_id)
);
```

#### shift_types
Types of shifts available.

```sql
CREATE TABLE shift_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,                    -- 'Waffle/Bartending', 'Cook', 'Clean/Serve'
  description TEXT,
  duration_hours DECIMAL(4,2) DEFAULT 3,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### shifts
Individual shift slots.

```sql
CREATE TABLE shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_type_id UUID REFERENCES shift_types NOT NULL,
  shift_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  max_slots INT DEFAULT 6,
  notes TEXT,
  year INT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### shift_signups
Member shift assignments.

```sql
CREATE TABLE shift_signups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID REFERENCES shifts NOT NULL,
  member_id UUID REFERENCES members NOT NULL,
  signed_up_by UUID REFERENCES members,  -- Self or admin
  status TEXT DEFAULT 'signed_up',       -- 'signed_up', 'confirmed', 'completed', 'no_show'
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(shift_id, member_id)
);
```

#### documents
Camp documents and required signatures.

```sql
CREATE TABLE documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  file_path TEXT,                        -- Supabase Storage path
  document_type TEXT NOT NULL,           -- 'required', 'resource'
  deadline DATE,
  year INT NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### document_signatures
Tracking signed documents.

```sql
CREATE TABLE document_signatures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID REFERENCES documents NOT NULL,
  member_id UUID REFERENCES members NOT NULL,
  signed_at TIMESTAMP DEFAULT NOW(),
  ip_address TEXT,
  UNIQUE(document_id, member_id)
);
```

#### document_reminders
Tracking sent reminders.

```sql
CREATE TABLE document_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID REFERENCES documents NOT NULL,
  member_id UUID REFERENCES members NOT NULL,
  reminder_type TEXT NOT NULL,           -- 'initial', '7day', '3day', '1day', 'overdue'
  sent_at TIMESTAMP DEFAULT NOW(),
  opened_at TIMESTAMP
);
```

#### important_dates
Admin-managed timeline.

```sql
CREATE TABLE important_dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  date DATE NOT NULL,
  category TEXT,                         -- 'dues', 'documents', 'tickets', 'event'
  is_visible BOOLEAN DEFAULT true,
  year INT NOT NULL,
  notify_days_before INT[],              -- [7, 3, 1]
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### camp_history
Previous camps members have been part of.

```sql
CREATE TABLE camp_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members NOT NULL,
  camp_name TEXT NOT NULL,
  bm_camp_id TEXT,                       -- From BM API if matched
  years INT[] NOT NULL,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### email_broadcasts
Admin-sent broadcast emails.

```sql
CREATE TABLE email_broadcasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  filter_criteria JSONB,
  sent_by UUID REFERENCES members,
  sent_at TIMESTAMP,
  recipient_count INT,
  year INT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
```

#### email_logs
All sent emails for tracking.

```sql
CREATE TABLE email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members,
  email_type TEXT NOT NULL,
  broadcast_id UUID REFERENCES email_broadcasts,
  subject TEXT NOT NULL,
  sent_at TIMESTAMP DEFAULT NOW(),
  opened_at TIMESTAMP,
  clicked_at TIMESTAMP
);
```

#### webhook_logs
Immutable webhook payload storage.

```sql
CREATE TABLE webhook_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,                -- 'givebutter', 'calcom'
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  processed_at TIMESTAMP,
  processing_status TEXT DEFAULT 'pending',
  error_message TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);
```

---

## Authentication Flow

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  /login     │────▶│  Supabase   │────▶│  Email sent │
│  (email)    │     │  Magic Link │     │             │
└─────────────┘     └─────────────┘     └─────────────┘
                                               │
                                               ▼
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  Redirect   │◀────│  Middleware │◀────│  /auth/     │
│  by role    │     │  (session)  │     │  callback   │
└─────────────┘     └─────────────┘     └─────────────┘
```

**Role-based redirects:**

| Role | Redirect |
|------|----------|
| admin | `/admin/dashboard` |
| member | `/member/dashboard` |
| applicant | `/apply/status` |
| New user | `/apply` |

**Route protection:**

| Route | Access |
|-------|--------|
| `/admin/*` | admin only |
| `/member/*` | member or admin |
| `/apply/*` | authenticated |
| `/api/webhooks/*` | public (signature verified) |

---

## Member Lifecycle

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  Register    │────▶│   Apply      │────▶│   Admin      │
│  (account)   │     │   (form)     │     │   Reviews    │
└──────────────┘     └──────────────┘     └──────────────┘
                                                 │
                                                 ▼ (manual gate)
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Active     │◀────│   Payment    │◀────│  Interview   │
│   Member     │     │   Received   │     │  Scheduled   │
└──────────────┘     └──────────────┘     └──────────────┘
```

**Status progression:**

1. `registered` — Account created
2. `pending` — Application submitted
3. `invite_sent` — Admin approved, interview link sent
4. `interview_scheduled` — Cal.com booking confirmed
5. `approved` — Interview passed, payment link sent
6. `active` — Dues paid

---

## Referral System

**Member referral links:**

```
https://wafflecamp.com/apply?ref=abc123
```

Each member has a unique `referral_code` in their record.

**Behavior:**

| Scenario | Result |
|----------|--------|
| Valid `?ref=` param | Referrer pre-filled, shown as chip |
| No param | Empty dropdown, user searches or selects "No referral" |
| Invalid code | Empty dropdown, silent fail |

**Member dashboard shows:**
- Their referral link with copy button
- Count of members they've referred

---

## Shelter & Pod System

**Hierarchy:**

```
Pod (neighbor group)
├── Shelter (RV, shiftpod, etc.)
│   └── Members
```

**Fee logic:**

| Condition | Fee Tier |
|-----------|----------|
| Owns RV with 50A | rv_50amp ($1,800) |
| Owns RV with 30A | rv_30amp ($1,500) |
| All others | base ($995) |

RV owners specify length and amperage when creating shelter.

**Shift coordination priority:**

1. Same shelter (strongest)
2. Same pod (secondary)
3. Any available

---

## Pricing System

**Three mechanisms:**

1. **Time-based windows** — Early bird, regular, late
2. **Sliding scale** — Min/max range with suggested amount
3. **Discount codes** — Fixed, percent, or set price

**Example 2026 pricing:**

| Window | Dates | Base | RV 30A | RV 50A |
|--------|-------|------|--------|--------|
| Early Bird | Jan 1-31 | $895 | $1,400 | $1,700 |
| Regular | Feb 1 - Apr 15 | $995 | $1,500 | $1,800 |
| Late | Apr 16+ | $1,095 | $1,600 | $1,900 |

---

## Payment Visibility

**Member view:**
- Current balance with itemized breakdown
- Payment history
- Pay now button if balance due

**Admin view:**
- Roster shows payment status badges (Paid / Partial / Unpaid)
- Filter by payment status
- Summary totals (collected vs outstanding)
- Manual payment recording option

---

## Shift System

**Eligibility rules:**
- Shift date must be within member's arrival/departure
- Build week shifts only for `is_build_week = true`

**Features:**
- Self-signup with slot limits
- Sheltermate/pod suggestions
- Minimum shift requirements
- Admin bulk assignment by shelter/pod

---

## Document Hub

**Two types:**

| Type | Purpose |
|------|---------|
| Required | Must sign to complete membership (waivers) |
| Resource | Reference materials (guides, checklists) |

**Automated reminders:**
- Initial when assigned
- 7/3/1 days before deadline
- Overdue notification to admin

---

## Important Dates

Admin-managed timeline with:
- Date, title, description
- Category (dues, documents, tickets, event)
- Automated reminder schedule (e.g., 7, 3, 1 days before)

Displayed as widget on member dashboard.

---

## Email System

**Broadcasts:**
- Rich text editor
- Filter recipients (all, attending, unpaid, build week, etc.)
- Variable interpolation ({{first_name}}, {{dues_owed}})
- Open/click tracking

**Automated alerts:**

| Trigger | Email |
|---------|-------|
| Payment due | Reminder with amount and deadline |
| Payment received | Confirmation receipt |
| Shift tomorrow | Reminder with time/location |
| Document due | Sign now link |
| Application status | Status update notification |
| Important date | Configurable reminders |

---

## Webhooks

**Endpoints:**

| Endpoint | Source | Action |
|----------|--------|--------|
| `/api/webhooks/calcom` | Cal.com | Update status → interview_scheduled |
| `/api/webhooks/givebutter` | Givebutter | Record payment, update status |

**Processing:**
1. Verify signature
2. Log raw payload (immutable)
3. Process and update database
4. Send confirmation email

---

## External Integrations

### Burning Man API

Request API key from https://api.burningman.org

**Current use:**
- Camp name autocomplete for camp history

**Phase 2:**
- Events browser
- Art installations map
- Playa resources for members

---

## Admin Views

```
/admin
├── /dashboard        — Stats, recent activity
├── /applications     — Application queue
├── /members          — Member roster
├── /shelters         — Shelters and assignments
├── /pods             — Pod management
├── /shifts           — Shift calendar
├── /documents        — Document management
├── /email            — Broadcasts and history
└── /settings
    ├── /fees         — Fee tier configuration
    ├── /pricing      — Pricing windows
    ├── /discounts    — Discount codes
    └── /dates        — Important dates
```

---

## Member Views

```
/member
├── /dashboard        — Overview, alerts, upcoming
├── /profile          — Edit personal info
├── /shifts           — Sign up for shifts
├── /shelter          — View assignment, manage if owner
├── /referrals        — Referral link, stats
├── /documents        — Sign required, view resources
└── /directory        — Camp member directory
```

---

## Application Views

```
/apply
├── /                 — Application form
├── /status           — Check application status
└── /interview        — Schedule interview (Cal.com embed)
```

---

## Phase 2 Features (Post-MVP)

- Playa resources (BM API events/art browser)
- Visual shelter placement map
- Inventory management
- Vendor/budget tracking
- Build/strike task management
- Round-robin interview assignment
- Automated shift scheduling suggestions

---

## Development Setup

**Local requirements:**
- Node.js 20+
- Docker (for Supabase local)
- pnpm 10.x

**Commands:**

```bash
# Clone template
git clone https://github.com/arhamkhnz/next-shadcn-admin-dashboard.git waffles-admin-app
cd waffles-admin-app

# Install dependencies
pnpm install

# Start Supabase local
supabase start

# Run migrations
supabase db reset

# Start dev server
pnpm dev
```

---

## Appendix: Fee Tier Examples

**2026 Default Configuration:**

| Tier | Display Name | Amount |
|------|--------------|--------|
| base | Base Dues | $995 |
| rv_30amp | 30 Amp RV | $1,500 |
| rv_50amp | 50 Amp RV | $1,800 |

**Discount Code Examples:**

| Code | Type | Value | Notes |
|------|------|-------|-------|
| BUILDER50 | fixed | $50 | Build week volunteers |
| SCHOLARSHIP | set_price | $0 | Full scholarship |
| RETURNING25 | percent | 25% | Returning members |

---

*Design approved: 2026-01-23*
