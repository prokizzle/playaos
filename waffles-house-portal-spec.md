# Waffles & House Membership Portal — Data Model & Feature Spec

Based on your master spreadsheet, here's how your current data structures map to a custom Next.js + Supabase portal.

---

## Current Data Flow (What You're Replacing)

```
Zeffy Form → Manual Copy/Paste → Google Sheets (Roster) → Manual Grouping → Shelter Sheet
                                      ↓
                               SAPs Sheet (Arrival/Departure Tracking)
                                      ↓
                               Shifts by Date (Manual Assignment)
                                      ↓
                               Headcounts (Dietary/Shirts aggregation)
```

**Pain Points Identified:**
- Zeffy data has 42 columns but only ~10 are actually used
- Shelter groupings are manually tracked with newline-separated names
- Shift assignments are copy/pasted into day-of-week columns
- Arrival/departure dates drive shift eligibility but aren't linked
- No automated headcount calculations per day

---

## Proposed Database Schema (Supabase/Postgres)

### Core Tables

```sql
-- Members (replaces Roster sheet)
CREATE TABLE members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users,  -- Links to Supabase Auth
  
  -- Basic Info
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  emergency_contact TEXT,  -- "Name, Relationship, Phone"
  birthday DATE,
  
  -- Camp Logistics
  shelter_type TEXT,  -- 'shiftpod', 'rv_30amp', 'rv_50amp', 'tent', 'shiftpod_mini'
  shelter_size TEXT,  -- '31ft', '45ft', 'Shiftpod III', etc.
  dietary_restrictions TEXT[],  -- ['vegan', 'gluten_free', 'nut_allergy']
  has_epipen BOOLEAN DEFAULT false,
  tshirt_size TEXT,
  
  -- Arrival/Departure (critical for shift scheduling)
  arrival_date DATE,
  arrival_method TEXT,  -- 'driving', 'burner_bus', 'burner_air', 'ride_share'
  departure_date DATE,
  is_early_build BOOLEAN DEFAULT false,  -- Pre-gate arrival
  is_strike BOOLEAN DEFAULT false,       -- Staying for strike
  
  -- Preferences
  cook_or_clean_preference TEXT,  -- 'cook', 'clean_serve', 'no_preference'
  
  -- Status
  role TEXT DEFAULT 'applicant',  -- 'applicant', 'member', 'admin', 'council'
  membership_status TEXT DEFAULT 'pending',  -- 'pending', 'interviewed', 'approved', 'rejected', 'paid'
  
  -- Payment
  membership_tier TEXT,  -- 'base', 'rv_30amp', 'rv_50amp', 'scholarship'
  amount_paid DECIMAL(10,2) DEFAULT 0,
  payment_date TIMESTAMP,
  givebutter_transaction_id TEXT,
  
  -- Tickets
  bm_tickets_secured BOOLEAN DEFAULT false,
  needs_sap_pass BOOLEAN DEFAULT false,
  bicycle_rental TEXT,  -- 'NONE', 'STANDARD', etc.
  
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Shelters (replaces Shelter sheet groupings)
CREATE TABLE shelters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shelter_number TEXT NOT NULL,  -- 'RV #1', 'Shiftpod #5', 'Tent #3'
  shelter_type TEXT NOT NULL,    -- 'rv_30amp', 'rv_50amp', 'shiftpod', 'tent', 'mini'
  shelter_size TEXT,             -- '31ft', '45ft', 'Shiftpod III'
  map_placement TEXT,            -- For physical layout
  lead_member_id UUID REFERENCES members,
  max_occupants INT DEFAULT 1,
  notes TEXT
);

-- Shelter Assignments (many-to-many, replaces "Confirmed in shelter" column)
CREATE TABLE shelter_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shelter_id UUID REFERENCES shelters NOT NULL,
  member_id UUID REFERENCES members NOT NULL,
  is_lead BOOLEAN DEFAULT false,
  UNIQUE(shelter_id, member_id)
);

-- Shift Types
CREATE TABLE shift_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,  -- 'Waffle/Bartending', 'Cook', 'Clean/Serve', 'Camp Shift'
  description TEXT,
  duration_hours DECIMAL(4,2) DEFAULT 3,
  requires_responsible_adult BOOLEAN DEFAULT false
);

-- Shifts (individual shift slots)
CREATE TABLE shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_type_id UUID REFERENCES shift_types NOT NULL,
  shift_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  max_slots INT DEFAULT 10,
  responsible_adults TEXT[],  -- Names of RAs for that day
  resident_dj TEXT,
  notes TEXT
);

-- Shift Assignments
CREATE TABLE shift_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id UUID REFERENCES shifts NOT NULL,
  member_id UUID REFERENCES members NOT NULL,
  assigned_by UUID REFERENCES members,  -- Admin who assigned
  is_batter_maker BOOLEAN DEFAULT false,  -- Special role flag
  status TEXT DEFAULT 'assigned',  -- 'assigned', 'confirmed', 'completed', 'no_show'
  UNIQUE(shift_id, member_id)
);

-- Applications (new - for interview workflow)
CREATE TABLE applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members NOT NULL,
  year INT NOT NULL,  -- 2025, 2026, etc.
  
  -- Application responses
  why_join TEXT,
  burning_man_experience TEXT,
  referred_by TEXT,
  
  -- Interview workflow
  status TEXT DEFAULT 'submitted',  -- 'submitted', 'interview_scheduled', 'interviewed', 'approved', 'rejected', 'waitlisted'
  assigned_interviewer_id UUID REFERENCES members,
  interview_scheduled_at TIMESTAMP,
  interview_notes TEXT,
  decision_made_by UUID REFERENCES members,
  decision_made_at TIMESTAMP,
  rejection_reason TEXT,
  
  created_at TIMESTAMP DEFAULT NOW()
);

-- Payments (webhook data from Givebutter)
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members,
  givebutter_transaction_id TEXT UNIQUE,
  amount DECIMAL(10,2) NOT NULL,
  payment_method TEXT,  -- 'card', 'apple_pay', 'google_pay'
  payment_status TEXT,  -- 'succeeded', 'pending', 'refunded'
  payment_date TIMESTAMP,
  tier TEXT,  -- 'base_dues', 'rv_30amp_fee', 'rv_50amp_fee', 'scholarship'
  extra_donation DECIMAL(10,2) DEFAULT 0,
  payout_date DATE,
  raw_webhook_data JSONB,  -- Store full Givebutter payload
  created_at TIMESTAMP DEFAULT NOW()
);

-- Documents (waivers, agreements)
CREATE TABLE documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  file_path TEXT NOT NULL,  -- Supabase Storage path
  required_for_membership BOOLEAN DEFAULT false,
  year INT
);

-- Document Signatures
CREATE TABLE document_signatures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID REFERENCES documents NOT NULL,
  member_id UUID REFERENCES members NOT NULL,
  signed_at TIMESTAMP DEFAULT NOW(),
  ip_address TEXT,
  UNIQUE(document_id, member_id)
);
```

---

## Feature Mapping: Spreadsheet → Portal

| Current Sheet | Portal Feature | Notes |
|---------------|----------------|-------|
| **2025 Camp Roster** | Members table + Member Dashboard | All 21 columns mapped to structured fields |
| **Shelter** | Shelters + Shelter Assignments | Proper many-to-many instead of newline-separated names |
| **Zeffy Data** | Payments table + Givebutter webhook | Auto-sync instead of manual copy |
| **Shifts by date** | Shifts + Shift Assignments | Calendar view with drag-drop assignment |
| **SAPs** | `arrival_date` + `is_early_build` fields | Automated headcount queries |
| **HEADCOUNTS Dietary & Shirts** | Computed views/queries | `SELECT dietary_restrictions, COUNT(*) GROUP BY...` |
| **placement** | Shelter map_placement field | Visual placement editor (Phase 2) |
| **Ticket Survey Responses** | Applications table | Formal intake workflow |

---

## Automated Calculations (Replace Manual Counting)

```sql
-- Daily headcount view
CREATE VIEW daily_headcounts AS
SELECT 
  d.date,
  COUNT(*) FILTER (WHERE m.arrival_date <= d.date AND m.departure_date >= d.date) as total_present,
  COUNT(*) FILTER (WHERE 'vegan' = ANY(m.dietary_restrictions) AND m.arrival_date <= d.date AND m.departure_date >= d.date) as vegans,
  COUNT(*) FILTER (WHERE 'gluten_free' = ANY(m.dietary_restrictions) AND m.arrival_date <= d.date AND m.departure_date >= d.date) as gluten_free
FROM generate_series('2025-08-24'::date, '2025-09-01'::date, '1 day') d(date)
CROSS JOIN members m
WHERE m.membership_status = 'paid'
GROUP BY d.date;

-- Shift eligibility (only assign shifts when member is present)
CREATE VIEW shift_eligible_members AS
SELECT 
  s.id as shift_id,
  s.shift_date,
  m.id as member_id,
  m.name
FROM shifts s
JOIN members m ON m.arrival_date <= s.shift_date AND m.departure_date >= s.shift_date
WHERE m.membership_status = 'paid';
```

---

## Google Sheets Export Mapping

For backward compatibility, export to a Google Sheet with these tabs:

| Portal Query | Sheet Tab | Columns |
|--------------|-----------|---------|
| `SELECT * FROM members WHERE membership_status = 'paid'` | Roster | Name, Email, Phone, Shelter Type, Arrival, Departure, etc. |
| `SELECT * FROM shelter_assignments JOIN shelters...` | Shelter Groupings | Shelter #, Lead, Members, Headcount |
| `SELECT date, total_present, vegans... FROM daily_headcounts` | Headcounts | Date, Total, Vegan, GF, etc. |
| `SELECT * FROM shift_assignments JOIN shifts...` | Shift Schedule | Date, Shift Type, Assigned Members |

---

## MVP Scope (1 Month)

### Week 1: Auth + Member CRUD
- [ ] Supabase Auth with magic links
- [ ] Members table with RLS policies
- [ ] Basic member profile view/edit
- [ ] Admin member list with search/filter

### Week 2: Application + Interview Workflow
- [ ] Public application form
- [ ] Admin application review queue
- [ ] Interview assignment (manual, not round-robin for MVP)
- [ ] Cal.com embed for interview scheduling
- [ ] Approve/Reject with email notifications

### Week 3: Payments + Shelter
- [ ] Givebutter webhook endpoint
- [ ] Payment status sync
- [ ] Shelter CRUD
- [ ] Shelter assignment UI (drag members into shelters)

### Week 4: Shifts + Export
- [ ] Shift calendar view
- [ ] Shift signup (members pick available slots)
- [ ] Admin shift assignment override
- [ ] Google Sheets export (one-click sync)
- [ ] Basic email reminders via Resend

### Phase 2 (Post-MVP)
- Round-robin interview assignment
- Visual shelter placement map
- Automated shift scheduling based on arrival/departure
- Bulk email campaigns
- Document upload + e-signature
- Ticket/SAP tracking integration
- Ops module (see below)

---

## Camp Ops Integration (from 2025_Waffle_Camp_Ops.xlsx)

The Ops spreadsheet covers **logistics and operations** that are separate from but related to membership. Here's how it maps:

### Sheets That Integrate with Membership Portal

| Ops Sheet | Portal Integration | Notes |
|-----------|-------------------|-------|
| **Interviews New Campers** | `applications` table | This IS your interview tracking! 92 records with status, notes, referrals |
| **Sign in out** | `members` + `shelters` | On-playa check-in, maps to shelter assignments |
| **Roster for Photos** | `members.photo_submitted` | Simple boolean flag |
| **Summer Camp** | Separate event module | Pre-burn prep attendance |

### Sheets That Stay Separate (Admin-Only Ops Tools)

| Ops Sheet | Recommendation | Notes |
|-----------|----------------|-------|
| **Vendor Payments** | Phase 2: Budget module | $100K+ in vendor contracts, payment tracking |
| **2025 - Need to Purchase** | Phase 2: Procurement | Purchase requests with status |
| **2025 Strike** | Phase 2: Task management | Strike day task assignments |
| **Build** | Phase 2: Task management | Build week checklist |
| **2025 Chilly Inventory** | Phase 2: Inventory | Kitchen/supplies tracking |
| **2025 Infra. Inventory** | Phase 2: Inventory | Power cables, distro boxes |
| **To Do List** | Phase 2: Project management | General camp tasks |

### Interview Tracking Deep Dive

Your current interview sheet has these fields that map directly:

```
Current Sheet Column → Portal Field
─────────────────────────────────────
In Progress → applications.status
  - "WELCOME EMAIL SENT" → 'welcome_sent'
  - "intro email sent" → 'intro_sent'  
  - "need to schedule intro call" → 'needs_scheduling'
  - "yes" → 'approved'
  - "DONE & REGISTERED" → 'paid'

Our last interaction w/ them → applications.last_contact_note
Shelter → members.shelter_type (or shelter assignment)
accepted? → applications.status = 'approved'
Name → members.name
Phone → members.phone
Email → members.email
Referred by → applications.referred_by
Virgin? → members.is_virgin_burner (boolean)
Camping with? → applications.camping_with_notes
Rowan's Notes → applications.interviewer_notes (JSON with interviewer name)
Ellis Notes → applications.interviewer_notes
Sage's Notes → applications.interviewer_notes
```

### Enhanced Application Status Flow

Based on your actual workflow from the Ops sheet:

```
┌─────────────────┐
│   Submitted     │ ← Application form filled
└────────┬────────┘
         ▼
┌─────────────────┐
│ Welcome Sent    │ ← Auto-email on submission
└────────┬────────┘
         ▼
┌─────────────────┐
│  Intro Sent     │ ← Admin sends intro/scheduling email
└────────┬────────┘
         ▼
┌─────────────────┐
│  Scheduled      │ ← Cal.com booking confirmed
└────────┬────────┘
         ▼
┌─────────────────┐
│  Interviewed    │ ← Call completed, notes added
└────────┬────────┘
         ▼
    ┌────┴────┐
    ▼         ▼
┌───────┐ ┌──────────┐
│Approved│ │ Rejected │
└───┬───┘ └──────────┘
    ▼
┌─────────────────┐
│ Payment Sent    │ ← Givebutter link emailed
└────────┬────────┘
         ▼
┌─────────────────┐
│     Paid        │ ← Webhook confirms payment
└─────────────────┘
```

### Multi-Interviewer Notes (Your Rowan/Ellis/Sage Pattern)

Instead of separate columns per interviewer, use JSONB:

```sql
-- In applications table
interviewer_notes JSONB DEFAULT '[]'

-- Example data:
[
  {"interviewer": "Rowan", "date": "2025-03-15", "note": "Great energy, experienced builder"},
  {"interviewer": "Ellis", "date": "2025-03-16", "note": "Confirmed shelter situation"},
  {"interviewer": "Sage", "date": "2025-03-17", "note": "Ready to register"}
]
```

This lets any admin add notes without hardcoding interviewer names into the schema.

---

## Phase 2: Ops Module (Post-MVP)

### Budget & Vendor Tracking

```sql
CREATE TABLE vendors (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT,  -- 'portos', 'power', 'trucking', 'tent', etc.
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  on_playa_address TEXT,
  notes TEXT
);

CREATE TABLE vendor_contracts (
  id UUID PRIMARY KEY,
  vendor_id UUID REFERENCES vendors,
  year INT NOT NULL,
  quote_amount DECIMAL(10,2),
  balance_due DECIMAL(10,2),
  due_date DATE,
  paid_date DATE,
  paid_via TEXT,  -- 'BofA', 'Camp Card', 'Personal Card'
  notes TEXT
);

CREATE TABLE vendor_payments (
  id UUID PRIMARY KEY,
  contract_id UUID REFERENCES vendor_contracts,
  amount DECIMAL(10,2),
  payment_date DATE,
  payment_method TEXT,
  paid_by UUID REFERENCES members,  -- Which admin paid
  notes TEXT
);
```

### Inventory Management

```sql
CREATE TABLE inventory_items (
  id UUID PRIMARY KEY,
  category TEXT,  -- 'chilly', 'infrastructure', 'lounge', 'swag'
  name TEXT NOT NULL,
  quantity TEXT,  -- '24 ea', '8/500ct', etc. (keep flexible)
  location TEXT,  -- 'B2', 'Chilly', etc.
  vendor TEXT,
  needs_purchase BOOLEAN DEFAULT false,
  purchase_date DATE,
  notes TEXT
);
```

### Task Management (Build/Strike)

```sql
CREATE TABLE tasks (
  id UUID PRIMARY KEY,
  category TEXT,  -- 'build', 'strike', 'prep', 'general'
  day TEXT,  -- 'Thursday', 'Sat', etc.
  order_num INT,
  description TEXT NOT NULL,
  lead_member_id UUID REFERENCES members,
  timing TEXT,
  notes TEXT,
  status TEXT DEFAULT 'pending',  -- 'pending', 'in_progress', 'completed'
  year INT
);

CREATE TABLE task_assignments (
  id UUID PRIMARY KEY,
  task_id UUID REFERENCES tasks,
  member_id UUID REFERENCES members
);
```

---

## Recommended MVP Scope Adjustment

Given that your **Interview tracking is already in the Ops sheet**, prioritize:

1. **Week 1:** Auth + Members + Applications (import existing interview data)
2. **Week 2:** Interview workflow UI (replaces Ops sheet "Interviews New Campers")
3. **Week 3:** Payments + Shelter assignments
4. **Week 4:** Shifts + Google Sheets export

The Ops sheet's vendor payments, inventory, and task management can remain in Google Sheets for now — they're admin-only workflows that don't need member-facing UI.

---

## Membership Tiers (from Zeffy)

| Tier | Price | Zeffy "Details" Value |
|------|-------|----------------------|
| Base Dues | $995 | `1x W&H Base Dues` |
| 30 Amp RV Fee | $1,500 | `1x 30 Amp RV or Trailer Fee` |
| 50 Amp RV Fee | $1,800 | `1x 50 Amp RV or Trailer Fee` |
| Scholarship | $0-variable | Custom handling |

---

## Key Zeffy→Givebutter Fields to Capture

From your 42-column Zeffy export, these are the ones that matter (map to Givebutter custom fields):

```
Payment Date → payments.payment_date
Total Amount → payments.amount
Payment Status → payments.payment_status
First name + Last name → members.name
Email → members.email
Phone Number → members.phone
Details → payments.tier (parse tier from text)
When Is Your Birthday? → members.birthday
What Is Your T-Shirt Size? → members.tshirt_size
Emergency Contact... → members.emergency_contact
Do You Prefer To Cook Or Clean...? → members.cook_or_clean_preference
What Type Of Shelter Will You Be Using? → members.shelter_type
What Are Your Dietary Restrictions? → members.dietary_restrictions
Do You Have Allergies...Epipen? → members.has_epipen
When Do You Plan On Arriving...? → members.arrival_date
When Do You Plan On Departing...? → members.departure_date
```

The acknowledgment checkboxes (columns 40-41) are captured at payment time and don't need storage—just verify they were checked.

---

## Three Portal Views

### 1. Applicant View (`/apply`, `/status`)
- Public application form
- Check application status
- Schedule interview (Cal.com embed)
- View approval/rejection

### 2. Member View (`/dashboard`)
- Profile management
- Payment status
- Shift signup calendar
- Shelter assignment (view only)
- Camp documents/waivers
- Arrival/departure updates

### 3. Admin View (`/admin/*`)
- `/admin/applications` - Review queue, assign interviewers, approve/reject
- `/admin/members` - Full member list, edit any member, payment status
- `/admin/shelters` - Create shelters, drag-drop member assignments
- `/admin/shifts` - Calendar view, assign members, see coverage gaps
- `/admin/headcounts` - Daily breakdown by dietary restriction
- `/admin/export` - One-click Google Sheets sync
