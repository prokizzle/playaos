# Member Camp Years — Year-Scoped Profile Data

**Date:** 2026-02-22
**Issue:** WAFW-102 (expanded scope)
**Status:** Design approved

## Problem

The `profiles` table has ~17 columns that are year-specific (attendance, travel, tickets, preferences) but stored without year context. This caused stale 2025 data to persist into 2026 since fields were either never reset or reset destructively via `rollover_year()`.

## Solution

New `member_camp_years` table — one row per member per year, append-only history.

### Data Model

```sql
CREATE TABLE member_camp_years (
  id      UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID    NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  year    INTEGER NOT NULL,

  -- attendance
  is_build_week  BOOLEAN,
  is_strike      BOOLEAN,

  -- travel: arrival
  arrival_date             DATE,
  arrival_time             TEXT,      -- "morning", "afternoon", "evening"
  build_arrival_date       DATE,
  transport_mode           transport_mode,
  burner_bus_arrival_date  DATE,
  burner_bus_arrival_time  TIME,
  burner_air_arrival_date  DATE,
  burner_air_arrival_time  TIME,
  private_plane_arrival_date  DATE,
  private_plane_arrival_time  TIME,

  -- travel: departure
  departure_date              DATE,
  departure_time              TEXT,      -- "morning", "afternoon", "evening"
  departure_transport_mode    transport_mode,
  burner_bus_departure_date   DATE,
  burner_bus_departure_time   TIME,
  burner_air_departure_date   DATE,
  burner_air_departure_time   TIME,
  private_plane_departure_date DATE,
  private_plane_departure_time TIME,

  -- tickets
  ticket_status              ticket_status,
  ticket_confirmation_number TEXT,
  ticket_notes               TEXT,
  has_will_call_ticket       BOOLEAN,

  -- preferences
  wants_bike_rental        BOOLEAN,
  bike_type_preference     TEXT,
  cook_or_clean_preference TEXT,
  container_service        TEXT,
  container_item_count     INTEGER,
  container_shipping_notes TEXT,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, year)
);
```

**30 columns** moving from profiles (+ `years_attended` dropped, now computed from rows).

### Convenience View

```sql
CREATE VIEW member_current_year AS
SELECT p.*, cy.*,
  s.shelter_type, s.id AS shelter_id,
  ds.has_paid_base_dues, ds.has_paid_rv_dues
FROM profiles p
LEFT JOIN member_camp_years cy
  ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
LEFT JOIN shelters s
  ON s.owner_user_id = p.id AND s.year = EXTRACT(YEAR FROM CURRENT_DATE)
LEFT JOIN member_dues_status ds
  ON ds.user_id = p.id;
```

### Row Creation

Upsert from whichever fires first:
- Member RSVPs / marks attending
- Admin approves application

```sql
INSERT INTO member_camp_years (user_id, year)
VALUES ($1, $2)
ON CONFLICT (user_id, year) DO NOTHING;
```

### Computed Fields

- `years_attended` — replaced by `SELECT year FROM member_camp_years WHERE user_id = $1`
- `is_attending_this_year` — replaced by row existence for current year

### Migration Strategy

1. Create `member_camp_years` table with RLS
2. Backfill historical attendance from `profiles.years_attended` array (empty rows)
3. Migrate current profile data into 2025 rows (preserves data for "same as last year?" UX)
4. Create `member_current_year` view
5. Drop 17 year-scoped columns + `years_attended` from `profiles`
6. Update `rollover_year()` — remove profile field resets

### Code Impact

**Writes** (upsert `member_camp_years` instead of `profiles.update`):
- RSVP / attendance flow
- Admin approval
- Member profile edit (travel, preferences)
- Admin tickets page
- Application wizard step 3
- Export / sheets actions

**Reads** — `member_current_year` view absorbs most read queries. Drizzle/raw SQL joins need updating.

**Analytics** — `identifyFromDb()` joins `member_camp_years` for ticket_status, is_build_week, etc.

### Existing Year-Scoped Tables (unchanged)

Already follow the right pattern:
- `shelters` (year column)
- `dues_payments` (year column)
- `sap_assignments` (year column)

These are joined into the `member_current_year` view for a single denormalized row.
