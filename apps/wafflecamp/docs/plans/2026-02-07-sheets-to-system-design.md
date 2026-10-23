# Sheets-to-System: Complete Operational Data Migration

## Context

Wafflecamp admins have run burns using Google Sheets for years. Two sheets (52 tabs total) track everything from member rosters to vendor payments to build-week schedules. The admin portal (Supabase + Next.js) already covers ~70% of these data domains, but admins still reach for sheets because:

1. Some data only lives in sheets (vendor quotes, on-playa vendors, interview notes)
2. Some views don't exist in the portal (shift calendar, early arrival grid, build/strike schedule)
3. The 2026 year hasn't been bootstrapped — no data to work with yet

**Goal:** Import 2025 sheet data into Supabase, roll it forward to 2026, and build the missing UI so admins can work entirely in the portal. Sheets become a read-only export target (already built via SheetDB sync).

## Strategy

Three sequential moves:

1. **Seed 2025 data** — One-time script reads from SheetDB APIs, maps 13 structured tabs into Supabase tables. Profiles matched by email; new members created with `invited_at = NULL`.
2. **Roll forward to 2026** — Admin clicks "Begin 2026" to clone structural data (vendors, inventory, shelters, shift templates) with status fields reset and `is_attending_this_year = NULL`.
3. **Build missing UI** — 3 new pages + 5 page enhancements so every sheet workflow has a portal equivalent.

## Sheet Tab Audit (52 tabs)

### Importable — structured data (13 tabs)

| Tab | Sheet | Target Table(s) | Notes |
|---|---|---|---|
| Zeffy Data | Camper Info | `payments` + `profiles` | 42 cols — richest member source. One-time historical import (Zeffy replaced by Givebutter). |
| 2025 Camp Roster | Camper Info | `profiles` + joins | 21 cols. Match by email, enrich from Zeffy-seeded profiles. |
| Shelter | Camper Info | `shelters` + `shelter_assignments` | Placement, leaders, occupants, shift cross-refs. |
| SS Tix | Camper Info | `profiles` (ticket fields) | Steward Sale ticket tracking, prior-year buyers. |
| Ticket Survey Responses | Camper Info | `profiles` | Interest/intent data (wants to camp, ticket plans, involvement). |
| Vendor Payments | Purchase List | `vendors` + `vendor_payments` + `vendor_quotes` | Quotes, payment timeline, % paid. Critical ops data. |
| 2025 infrastucture | Purchase List | `vendors` | Outreach tracking (email sent, estimate received, deadline). |
| Interviews/New Campers | Purchase List | `applications` + notes | Per-interviewer notes, referral source, acceptance status. |
| On Playa Vendor | Purchase List | `vendors` (type=on_playa) | Playa-local vendor directory with contacts. |
| 2025 Chilly Inventory | Purchase List | `inventory_items` | Category, item, count, vendor. |
| 2024 Inventory/Purchases | Purchase List | `inventory_items` (year=2024) | Historical baseline. |
| 2024 Timeline | Purchase List | `important_dates` | Milestone dates. |
| Roster for Photos | Purchase List | `profiles` | Minor — photo taken checkbox. |

### System should auto-generate (6 tabs)

These are hand-built grids in sheets that the system can derive from existing data:

| Tab | What it is | Data source |
|---|---|---|
| SAPs | Early arrival grid — who arrives which day, SAP status | `profiles.arrival_date` + `sap_assignments` |
| Shifts by date | Calendar: shift types x days x signups | `shifts` + `shift_signups` |
| Build | Daily build-week task schedule | `tasks` (phase=build_week) |
| 2025 Strike | Strike task checklist | `tasks` (phase=strike) |
| HEADCOUNTS Dietary & Shirts | Dietary + tshirt summary | `daily_headcount` + `tshirt_size_totals` views |
| Summer Camp meals | Meal grid by date | `menu_items` |

### Empty, freeform, or template (25 tabs) — skip

17 completely empty tabs (placeholder infrastructure categories, scratch sheets). 8 freeform text (to-do lists, interview script template, reno prep notes, lessons learned). Not importable as structured data.

### Already handled (2 tabs)

2025 Camp Roster and 2025 - Need to Purchase? — SheetDB export sync built.

### Historical / lower priority (6 tabs)

2024 Infrastructure, 2024 Layout, Strike (2024), 2024 Summer Camp, Lessons for 2024, Summer Camp 25 — same patterns as 2025 equivalents.

## Schema Changes

### New columns

| Table | Column | Type | Purpose |
|---|---|---|---|
| `profiles` | `invited_at` | `timestamptz null` | NULL = imported but not yet invited to log in |

### New tables

```sql
-- Year lifecycle management
create table camp_years (
  year int primary key,
  status text not null default 'planning' check (status in ('planning', 'active', 'finalized')),
  started_at timestamptz,
  finalized_at timestamptz,
  rolled_from_year int references camp_years(year),
  lessons_learned text,
  created_at timestamptz default now()
);

-- Vendor quote tracking (year-over-year comparison)
create table vendor_quotes (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  year int not null,
  quote_amount numeric,
  prior_year_amount numeric,
  deadline date,
  estimate_received boolean default false,
  email_sent_at timestamptz,
  notes text,
  created_at timestamptz default now(),
  unique (vendor_id, year)
);

-- On-playa sign in/out presence tracking
create table checkin_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  checked_in_at timestamptz not null default now(),
  checked_out_at timestamptz,
  type text check (type in ('placement', 'donation', 'lnt', 'general')),
  notes text
);

-- Admin team structure
create table admin_teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  year int not null,
  description text,
  responsibilities text,
  created_at timestamptz default now()
);

create table admin_team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references admin_teams(id) on delete cascade,
  user_id uuid not null references profiles(id),
  role text default 'member' check (role in ('lead', 'member')),
  created_at timestamptz default now(),
  unique (team_id, user_id)
);
```

### Modifications to existing tables

```sql
-- Vendors: add type and outreach tracking
alter table vendors add column vendor_type text default 'contractor'
  check (vendor_type in ('contractor', 'on_playa'));
alter table vendors add column on_playa_address text;
alter table vendors add column website text;
```

## Seed Script Design

One-time script that reads from SheetDB and populates Supabase with 2025 data.

### Import order (dependencies matter)

1. **Zeffy Data** → `profiles` (create by email match) + `payments`
   - Creates profiles with `invited_at = NULL`, fills: birthday, tshirt_size, dietary_restrictions, shelter type preference, arrival/departure, epipen, cook_or_clean_preference
   - Creates payment records with amounts, dates, methods
2. **Camp Roster** → enrich `profiles` + create `shelter_assignments` + `shift_signups`
   - Fills: emergency contact, phone, ticket status, shelter info, shift assignments, dues status
3. **SS Tix** → update `profiles` ticket fields
4. **Ticket Survey** → update `profiles` (years_attended, involvement interest)
5. **Shelter tab** → create `shelters` + `shelter_assignments`, set leader flags
6. **Vendor Payments** → create `vendors` + `vendor_payments` + `vendor_quotes`
7. **Infrastructure** → update `vendors` with outreach status
8. **On Playa Vendors** → create `vendors` with type=on_playa
9. **Interviews/New Campers** → create `applications` with interviewer notes
10. **Chilly Inventory** → create `inventory_items`
11. **2024 Inventory** → create `inventory_items` (year=2024)
12. **2024 Timeline** → create `important_dates`

### Match strategy

- **Email** is the primary match key for profiles
- Upsert pattern: if profile exists by email, update fields that are NULL (don't overwrite portal-entered data)
- New profiles get `invited_at = NULL` to distinguish from portal-registered users
- All imported records get `year = 2025`

## Year Rollover Design

Admin UI button: "Finalize {current year}" then "Begin {next year}"

### Finalize year

- Sets `camp_years.status = 'finalized'`, records `finalized_at`
- Captures summary stats in `camp_history`
- Existing data remains accessible but read-only in the UI (filter by year)

### Begin new year

Clones structural data with status reset:

| What rolls forward | What resets |
|---|---|
| Vendor list (names, contacts, categories) | Quotes, payment amounts, dates, % paid |
| Inventory items (names, categories, locations) | Quantities on hand, purchase status, condition |
| Shelter definitions (names, types, sizes) | Assignments, occupants |
| Shift types (not specific dated shifts) | All shift instances, signups |
| Fee tiers and discount structures | Applied discounts, payment records |
| Admin team structure | (carries forward as-is) |
| Member profiles | `is_attending_this_year = NULL` (undecided, not false) |

## Admin UI Build List

### New pages (3)

**`/admin/settings/years`** — Year lifecycle management
- Current year status (planning / active / finalized)
- "Finalize 2025" and "Begin 2026" buttons
- Lessons learned text area per year
- Year-over-year summary stats

**`/admin/settings/teams`** — Admin team structure
- CRUD for teams with name, description, responsibilities
- Assign members with lead/member roles
- Per-year team rosters

**`/admin/checkin`** — On-playa sign in/out
- Check in/out form (select member, type, optional notes)
- Live presence list (who's currently checked in)
- History log with filters

### Enhancements to existing pages (5)

**`/admin/vendors`** — Vendor payment tracking
- Add quote tracking (this year's quote vs last year's total)
- Payment timeline with % paid, balance due, deadline
- Outreach status (email sent, estimate received)
- Tab or filter for on-playa vendors
- Year filter

**`/admin/sap`** — Early arrival grid
- Grid view: dates as columns, members as rows
- Show SAP allocation status per member per day
- Auto-populate from `profiles.arrival_date` + `sap_assignments`

**`/admin/shifts`** — Calendar/grid view
- Grid: shift types as rows, dates as columns, signup counts in cells
- Click cell to see/manage signups for that shift+date
- Gaps highlighted (shifts with no signups)

**`/admin/tasks`** — Phase schedule views
- Daily view for build week: tasks grouped by date
- Daily view for strike: tasks grouped by date
- Reno prep phase filter

**`/admin/export`** — Already complete
- SheetDB sync for camper info and purchase list (built today)

## Implementation Phases

### Phase 1: Schema & Seed (foundation)
- Run schema migrations (new tables, new columns)
- Build and run seed script to import 2025 data
- Build year rollover function
- Build `/admin/settings/years` page
- Roll forward to 2026

### Phase 2: Core Admin Enhancements
- Vendor payment tracking enhancements
- Early arrival grid view
- Shift calendar view
- Build/Strike schedule views

### Phase 3: Supporting Features
- Admin teams page
- On-playa check-in page
- Invite broadcast for imported members (`invited_at IS NULL`)

### Phase 4: Ongoing
- Admins work in portal for 2026
- Use SheetDB sync to push snapshots to sheets when needed for offline playa use
- Fix UX issues as they surface through real usage
