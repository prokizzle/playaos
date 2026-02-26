# Member Camp Years Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Move 30 year-scoped columns from `profiles` to a new `member_camp_years` table, giving every member an append-only history of camp data per year.

**Architecture:** New `member_camp_years` table with `(user_id, year)` unique constraint. Reads use a `member_current_year` view that left-joins profiles with the current year's row. Writes upsert into `member_camp_years` directly. `is_attending_this_year` becomes row-existence, `years_attended` becomes computed.

**Tech Stack:** Supabase (Postgres), Drizzle ORM, Next.js server actions, Vitest

**Design doc:** `docs/plans/2026-02-22-member-camp-years-design.md`

---

## Columns Moving to `member_camp_years`

These 30 columns are removed from `profiles` and added to the new table:

**Attendance:** `is_build_week`, `is_strike`

**Travel (arrival):** `arrival_date`, `arrival_time`, `build_arrival_date`, `transport_mode`, `burner_bus_arrival_date`, `burner_bus_arrival_time`, `burner_air_arrival_date`, `burner_air_arrival_time`, `private_plane_arrival_date`, `private_plane_arrival_time`

**Travel (departure):** `departure_date`, `departure_time`, `departure_transport_mode`, `burner_bus_departure_date`, `burner_bus_departure_time`, `burner_air_departure_date`, `burner_air_departure_time`, `private_plane_departure_date`, `private_plane_departure_time`

**Tickets:** `ticket_status`, `ticket_confirmation_number`, `ticket_notes`, `has_will_call_ticket`

**Preferences:** `wants_bike_rental`, `bike_type_preference`, `cook_or_clean_preference`, `container_service`, `container_item_count`, `container_shipping_notes`

**Dropped (computed):** `is_attending_this_year` (row existence), `years_attended` (query all years)

---

### Task 1: Database Migration

**Files:**
- Create: `supabase/migrations/00173_create_member_camp_years.sql`
- Delete: `supabase/migrations/00172_make_ticket_status_nullable.sql` (superseded)

**Step 1: Write the migration**

```sql
-- WAFW-102: Create member_camp_years table
-- Moves 30 year-scoped columns from profiles to a per-year join table.
-- Append-only history: one row per member per camp year.

-- 1. Create table
CREATE TABLE member_camp_years (
  id      UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID    NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  year    INTEGER NOT NULL,

  -- attendance
  is_build_week  BOOLEAN,
  is_strike      BOOLEAN,

  -- travel: arrival
  arrival_date             DATE,
  arrival_time             TEXT,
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
  departure_time              TEXT,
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

-- Indexes
CREATE INDEX idx_member_camp_years_user ON member_camp_years(user_id);
CREATE INDEX idx_member_camp_years_year ON member_camp_years(year);
CREATE INDEX idx_member_camp_years_ticket ON member_camp_years(ticket_status) WHERE ticket_status IS NOT NULL;

-- RLS
ALTER TABLE member_camp_years ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view own camp years"
  ON member_camp_years FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Members can update own current year"
  ON member_camp_years FOR UPDATE TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Members can insert own camp year"
  ON member_camp_years FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admins can manage all camp years"
  ON member_camp_years FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 2. Backfill historical attendance from years_attended array
INSERT INTO member_camp_years (user_id, year)
SELECT p.id, unnest(p.years_attended)
FROM profiles p
WHERE p.years_attended IS NOT NULL
  AND array_length(p.years_attended, 1) > 0
ON CONFLICT (user_id, year) DO NOTHING;

-- 3. Save current profile data as 2025 rows
INSERT INTO member_camp_years (
  user_id, year,
  is_build_week, is_strike,
  arrival_date, arrival_time, build_arrival_date,
  transport_mode,
  burner_bus_arrival_date, burner_bus_arrival_time,
  burner_air_arrival_date, burner_air_arrival_time,
  burner_air_departure_date, burner_air_departure_time,
  private_plane_arrival_date, private_plane_arrival_time,
  private_plane_departure_date, private_plane_departure_time,
  departure_date, departure_time, departure_transport_mode,
  burner_bus_departure_date, burner_bus_departure_time,
  ticket_status, ticket_confirmation_number, ticket_notes, has_will_call_ticket,
  wants_bike_rental, bike_type_preference, cook_or_clean_preference,
  container_service, container_item_count, container_shipping_notes
)
SELECT
  id, 2025,
  is_build_week, is_strike,
  arrival_date, arrival_time, build_arrival_date,
  transport_mode,
  burner_bus_arrival_date, burner_bus_arrival_time,
  burner_air_arrival_date, burner_air_arrival_time,
  burner_air_departure_date, burner_air_departure_time,
  private_plane_arrival_date, private_plane_arrival_time,
  private_plane_departure_date, private_plane_departure_time,
  departure_date, departure_time, departure_transport_mode,
  burner_bus_departure_date, burner_bus_departure_time,
  ticket_status, ticket_confirmation_number, ticket_notes, has_will_call_ticket,
  wants_bike_rental, bike_type_preference, cook_or_clean_preference,
  container_service, container_item_count, container_shipping_notes
FROM profiles
ON CONFLICT (user_id, year) DO UPDATE SET
  is_build_week = EXCLUDED.is_build_week,
  is_strike = EXCLUDED.is_strike,
  arrival_date = EXCLUDED.arrival_date,
  arrival_time = EXCLUDED.arrival_time,
  build_arrival_date = EXCLUDED.build_arrival_date,
  transport_mode = EXCLUDED.transport_mode,
  burner_bus_arrival_date = EXCLUDED.burner_bus_arrival_date,
  burner_bus_arrival_time = EXCLUDED.burner_bus_arrival_time,
  burner_air_arrival_date = EXCLUDED.burner_air_arrival_date,
  burner_air_arrival_time = EXCLUDED.burner_air_arrival_time,
  burner_air_departure_date = EXCLUDED.burner_air_departure_date,
  burner_air_departure_time = EXCLUDED.burner_air_departure_time,
  private_plane_arrival_date = EXCLUDED.private_plane_arrival_date,
  private_plane_arrival_time = EXCLUDED.private_plane_arrival_time,
  private_plane_departure_date = EXCLUDED.private_plane_departure_date,
  private_plane_departure_time = EXCLUDED.private_plane_departure_time,
  departure_date = EXCLUDED.departure_date,
  departure_time = EXCLUDED.departure_time,
  departure_transport_mode = EXCLUDED.departure_transport_mode,
  burner_bus_departure_date = EXCLUDED.burner_bus_departure_date,
  burner_bus_departure_time = EXCLUDED.burner_bus_departure_time,
  ticket_status = EXCLUDED.ticket_status,
  ticket_confirmation_number = EXCLUDED.ticket_confirmation_number,
  ticket_notes = EXCLUDED.ticket_notes,
  has_will_call_ticket = EXCLUDED.has_will_call_ticket,
  wants_bike_rental = EXCLUDED.wants_bike_rental,
  bike_type_preference = EXCLUDED.bike_type_preference,
  cook_or_clean_preference = EXCLUDED.cook_or_clean_preference,
  container_service = EXCLUDED.container_service,
  container_item_count = EXCLUDED.container_item_count,
  container_shipping_notes = EXCLUDED.container_shipping_notes;

-- 4. Create convenience view
CREATE VIEW member_current_year AS
SELECT
  p.*,
  cy.year AS camp_year,
  cy.is_build_week, cy.is_strike,
  cy.arrival_date, cy.arrival_time, cy.build_arrival_date,
  cy.transport_mode,
  cy.burner_bus_arrival_date, cy.burner_bus_arrival_time,
  cy.burner_air_arrival_date, cy.burner_air_arrival_time,
  cy.private_plane_arrival_date, cy.private_plane_arrival_time,
  cy.departure_date, cy.departure_time, cy.departure_transport_mode,
  cy.burner_bus_departure_date, cy.burner_bus_departure_time,
  cy.burner_air_departure_date, cy.burner_air_departure_time,
  cy.private_plane_departure_date, cy.private_plane_departure_time,
  cy.ticket_status, cy.ticket_confirmation_number, cy.ticket_notes, cy.has_will_call_ticket,
  cy.wants_bike_rental, cy.bike_type_preference, cy.cook_or_clean_preference,
  cy.container_service, cy.container_item_count, cy.container_shipping_notes,
  (cy.id IS NOT NULL) AS is_attending_this_year
FROM profiles p
LEFT JOIN member_camp_years cy
  ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE);

-- 5. Update ticket_gaps view
CREATE OR REPLACE VIEW ticket_gaps AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  cy.ticket_status,
  p.status AS member_status,
  a.status AS application_status
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
LEFT JOIN applications a ON a.user_id = p.id
  AND a.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE (cy.ticket_status = 'need_ticket' OR cy.ticket_status IS NULL)
  AND (p.status = 'active' OR a.status = 'approved')
ORDER BY p.name;

-- 6. Drop year-scoped columns from profiles
ALTER TABLE profiles
  DROP COLUMN IF EXISTS is_attending_this_year,
  DROP COLUMN IF EXISTS is_build_week,
  DROP COLUMN IF EXISTS is_strike,
  DROP COLUMN IF EXISTS arrival_date,
  DROP COLUMN IF EXISTS arrival_time,
  DROP COLUMN IF EXISTS build_arrival_date,
  DROP COLUMN IF EXISTS transport_mode,
  DROP COLUMN IF EXISTS burner_bus_arrival_date,
  DROP COLUMN IF EXISTS burner_bus_arrival_time,
  DROP COLUMN IF EXISTS burner_air_arrival_date,
  DROP COLUMN IF EXISTS burner_air_arrival_time,
  DROP COLUMN IF EXISTS burner_air_departure_date,
  DROP COLUMN IF EXISTS burner_air_departure_time,
  DROP COLUMN IF EXISTS private_plane_arrival_date,
  DROP COLUMN IF EXISTS private_plane_arrival_time,
  DROP COLUMN IF EXISTS private_plane_departure_date,
  DROP COLUMN IF EXISTS private_plane_departure_time,
  DROP COLUMN IF EXISTS departure_date,
  DROP COLUMN IF EXISTS departure_time,
  DROP COLUMN IF EXISTS departure_transport_mode,
  DROP COLUMN IF EXISTS burner_bus_departure_date,
  DROP COLUMN IF EXISTS burner_bus_departure_time,
  DROP COLUMN IF EXISTS ticket_status,
  DROP COLUMN IF EXISTS ticket_confirmation_number,
  DROP COLUMN IF EXISTS ticket_notes,
  DROP COLUMN IF EXISTS has_will_call_ticket,
  DROP COLUMN IF EXISTS wants_bike_rental,
  DROP COLUMN IF EXISTS bike_type_preference,
  DROP COLUMN IF EXISTS cook_or_clean_preference,
  DROP COLUMN IF EXISTS container_service,
  DROP COLUMN IF EXISTS container_item_count,
  DROP COLUMN IF EXISTS container_shipping_notes,
  DROP COLUMN IF EXISTS years_attended;

-- 7. Update rollover_year() — remove profile field resets
CREATE OR REPLACE FUNCTION rollover_year(from_year INT, to_year INT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  from_status TEXT;
BEGIN
  SELECT status INTO from_status FROM camp_years WHERE year = from_year;
  IF from_status IS NULL THEN
    RAISE EXCEPTION 'Camp year % does not exist', from_year;
  END IF;
  IF from_status <> 'finalized' THEN
    RAISE EXCEPTION 'Camp year % must be finalized before rollover (current status: %)', from_year, from_status;
  END IF;

  INSERT INTO camp_years (year, status, started_at, rolled_from_year)
  VALUES (to_year, 'planning', NOW(), from_year)
  ON CONFLICT (year) DO NOTHING;

  -- Clone vendors with ID mapping
  WITH vendor_map AS (
    INSERT INTO vendors (name, contact_name, contact_email, contact_phone, service_type, vendor_type, website, notes, year)
    SELECT name, contact_name, contact_email, contact_phone, service_type, vendor_type, website, notes, to_year
    FROM vendors WHERE year = from_year
    RETURNING id AS new_id, name
  ),
  old_vendors AS (
    SELECT id AS old_id, name, ROW_NUMBER() OVER (ORDER BY id) AS rn FROM vendors WHERE year = from_year
  ),
  new_vendors AS (
    SELECT new_id, name, ROW_NUMBER() OVER (ORDER BY new_id) AS rn FROM vendor_map
  ),
  id_map AS (
    SELECT o.old_id, n.new_id FROM old_vendors o JOIN new_vendors n ON o.rn = n.rn
  )
  INSERT INTO vendor_quotes (vendor_id, year, notes)
  SELECT m.new_id, to_year, vq.notes
  FROM vendor_quotes vq JOIN id_map m ON m.old_id = vq.vendor_id
  WHERE vq.year = from_year;

  INSERT INTO inventory_items (name, description, category, location, quantity_needed, unit_cost, purchase_url, notes, year, quantity_on_hand, need_to_purchase)
  SELECT name, description, category, location, quantity_needed, unit_cost, purchase_url, notes, to_year, 0, FALSE
  FROM inventory_items WHERE year = from_year;

  INSERT INTO discount_codes (code, description, discount_type, discount_value, applies_to, max_uses, is_active, year, current_uses, valid_from, valid_until)
  SELECT code, description, discount_type, discount_value, applies_to, max_uses, is_active, to_year, 0, NULL, NULL
  FROM discount_codes WHERE year = from_year;

  INSERT INTO important_dates (title, description, date, category, is_visible, year, notify_days_before)
  SELECT title, description, (to_year || '-' || TO_CHAR(date, 'MM-DD'))::DATE, category, is_visible, to_year, notify_days_before
  FROM important_dates WHERE year = from_year;

  -- No more profile field resets needed — member_camp_years is append-only.
  -- New year starts with no rows; members create rows when they RSVP.
END;
$$;

-- 8. Drop index that referenced profiles.ticket_status
DROP INDEX IF EXISTS idx_profiles_ticket_status;

-- 9. Enable realtime if needed
ALTER PUBLICATION supabase_realtime ADD TABLE member_camp_years;
```

**Step 2: Apply migration locally**

Run: `supabase db push --local`
Expected: migration applies without errors.

**Step 3: Regenerate types**

Run: `pnpm db:types && pnpm db:pull`
Expected: `database.types.ts` gains `member_camp_years` table, `profiles` loses the 30 columns.

**Step 4: Commit**

```
feat(db): create member_camp_years table (WAFW-102)
```

---

### Task 2: Helper — upsertCampYear utility

**Files:**
- Create: `src/lib/queries/camp-years.ts`

**Step 1: Write the helper**

A shared upsert function used by all write call sites. Takes `user_id`, `year`, and a partial set of year-scoped fields.

```typescript
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

type Client = SupabaseClient<Database>;
type CampYearFields = Database["public"]["Tables"]["member_camp_years"]["Insert"];

/**
 * Upsert a member's camp year data.
 * Creates the row if it doesn't exist, merges fields if it does.
 */
export async function upsertCampYear(
  supabase: Client,
  userId: string,
  year: number,
  fields: Partial<Omit<CampYearFields, "id" | "user_id" | "year" | "created_at" | "updated_at">>,
) {
  return supabase
    .from("member_camp_years")
    .upsert(
      { user_id: userId, year, ...fields, updated_at: new Date().toISOString() },
      { onConflict: "user_id,year" },
    );
}

/**
 * Get a member's camp year data for a specific year.
 */
export async function getCampYear(supabase: Client, userId: string, year: number) {
  return supabase
    .from("member_camp_years")
    .select("*")
    .eq("user_id", userId)
    .eq("year", year)
    .maybeSingle();
}

/**
 * Get all years a member has attended (replaces years_attended array).
 */
export async function getYearsAttended(supabase: Client, userId: string) {
  const { data } = await supabase
    .from("member_camp_years")
    .select("year")
    .eq("user_id", userId)
    .order("year");
  return data?.map((r) => r.year) ?? [];
}

/**
 * Check if a member is attending a given year (replaces is_attending_this_year).
 */
export async function isAttending(supabase: Client, userId: string, year: number) {
  const { data } = await supabase
    .from("member_camp_years")
    .select("id")
    .eq("user_id", userId)
    .eq("year", year)
    .maybeSingle();
  return data !== null;
}
```

**Step 2: Export from queries barrel**

Add to `src/lib/queries/index.ts`:
```typescript
export * from "./camp-years";
```

**Step 3: Commit**

```
feat(queries): add upsertCampYear helper (WAFW-102)
```

---

### Task 3: Member profile actions — split writes

**Files:**
- Modify: `src/app/(portal)/member/profile/actions.ts`
- Modify: `src/app/(portal)/member/profile/actions.test.ts`

**Summary:** `updateProfile()` currently writes everything to `profiles`. Split it: profile fields stay on `profiles`, year-scoped fields go to `upsertCampYear()`.

**Key changes:**
1. Import `upsertCampYear`, `getYearsAttended` from `@/lib/queries/camp-years`
2. Split the `.update()` call: profile-only fields → `profiles`, year-scoped → `upsertCampYear()`
3. Remove `years_attended` from the Zod schema (computed field, no longer writable)
4. Remove `is_attending_this_year` from schema — creating a camp year row = attending
5. The logistics change detection reads from `member_camp_years` for old values
6. `getProfile()` needs to join `member_camp_years` for the current year

**Year-scoped fields to move to upsertCampYear:**
```
arrival_date, arrival_time, departure_date, departure_time,
is_build_week, build_arrival_date, is_strike,
transport_mode, burner_bus_arrival_date, burner_bus_arrival_time,
burner_air_arrival_date, burner_air_arrival_time,
burner_air_departure_date, burner_air_departure_time,
private_plane_arrival_date, private_plane_arrival_time,
private_plane_departure_date, private_plane_departure_time,
departure_transport_mode, burner_bus_departure_date, burner_bus_departure_time,
container_service, container_item_count, container_shipping_notes,
wants_bike_rental, bike_type_preference, cook_or_clean_preference
```

**Profile-only fields staying on profiles.update:**
```
first_name, last_name, phone, emergency_contact_*, birthday,
dietary_restrictions, other_allergies, has_epipen, tshirt_size,
team_interests, admin_title, playa_name, bio, home_city,
referred_by_user_id, social_media, show_socials_in_directory,
directory_name_display
```

**Step 1: Update the action**
- Split `profileSchema` — remove year-scoped fields, keep them in a separate `campYearSchema`
- In `updateProfile()`: two writes in parallel — `profiles.update()` + `upsertCampYear()`
- Old profile comparison: fetch old camp year data from `member_camp_years` for diff
- Remove `years_attended` write (now computed)

**Step 2: Update `getProfile()`**
- Join `member_camp_years` for current year data:
  ```typescript
  const [{ data: profile }, { data: campYear }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("member_camp_years").select("*").eq("user_id", user.id).eq("year", currentYear).maybeSingle(),
  ]);
  return { ...profile, ...campYear };
  ```

**Step 3: Update tests**

**Step 4: Commit**

```
refactor(profile): split year-scoped writes to member_camp_years (WAFW-102)
```

---

### Task 4: Member profile API route

**Files:**
- Modify: `src/app/api/member/profile/route.ts`

**Summary:** GET joins `member_camp_years` for year fields. PATCH splits writes like Task 3.

**Key changes:**
1. GET: fetch profile + camp year in parallel, merge for response
2. PATCH: split year-scoped fields to `upsertCampYear()`, profile fields to `profiles.update()`
3. `yearsAttended` in response: query from `member_camp_years` instead of `profiles.years_attended`

**Step 1: Update GET handler**
- Two parallel queries: `profiles.select("*")` + `member_camp_years.select("*").eq("year", currentYear)`
- Merge into response object

**Step 2: Update PATCH handler**
- Separate year-scoped field writes to `upsertCampYear()`
- Remove `yearsAttended` from writable schema

**Step 3: Commit**

```
refactor(api): update member profile API for camp years (WAFW-102)
```

---

### Task 5: Admin tickets page

**Files:**
- Modify: `src/app/(portal)/admin/tickets/page.tsx`

**Summary:** Ticket data now lives on `member_camp_years`. Queries and updates target the new table.

**Key changes:**
1. Query: join `member_camp_years` for ticket fields, filter by current year
2. `updateTicketStatus` server action: `upsertCampYear()` instead of `profiles.update()`
3. Filter for "attending" members: `INNER JOIN member_camp_years` (row exists = attending)
4. Keep the null handling from WAFW-102 work

**Step 1: Update query**
```typescript
const currentYear = new Date().getFullYear();
let query = supabase
  .from("member_camp_years")
  .select("user_id, ticket_status, ticket_confirmation_number, ticket_notes, year, profile:profiles!inner(id, name, email, status, role)")
  .eq("year", currentYear);
```

**Step 2: Update `updateTicketStatus`**
```typescript
await upsertCampYear(supabase, userId, currentYear, {
  ticket_status: status,
  ticket_confirmation_number: confirmationNumber || null,
});
```

**Step 3: Commit**

```
refactor(tickets): read/write from member_camp_years (WAFW-102)
```

---

### Task 6: Admin email actions

**Files:**
- Modify: `src/app/(portal)/admin/email/actions.ts`

**Summary:** Filters that reference `is_attending_this_year`, `is_build_week`, `ticket_status` switch to `member_camp_years`.

**Key changes:**
1. `getFilteredRecipients()`: join `member_camp_years` for `isAttending` and `isBuildWeek` filters
2. `getSegmentCounts()`: ticket/build-week counts query `member_camp_years` instead of `profiles`
3. `listProfiles` helper may need updating if it's used with these filters

**Step 1: Update filters**
- For `isAttending` filter: use `member_camp_years` inner join (row exists = attending)
- For `isBuildWeek` filter: filter on `member_camp_years.is_build_week`

**Step 2: Update segment counts**
- Replace `.eq("is_build_week", true)` on profiles with query on `member_camp_years`
- Replace `.eq("is_attending_this_year", true).is("ticket_status", null)` with joined query

**Step 3: Commit**

```
refactor(email): use member_camp_years for filters (WAFW-102)
```

---

### Task 7: Admin export (sheets)

**Files:**
- Modify: `src/app/(portal)/admin/export/sheets-actions.ts`

**Summary:** The sheets export fetches `ticket_status`, `arrival_date`, `departure_date`, `wants_bike_rental` and filters by `is_attending_this_year`. All move to `member_camp_years`.

**Key changes:**
1. Join `member_camp_years` for year-scoped fields
2. Replace `.eq("is_attending_this_year", true)` with inner join on `member_camp_years`

**Step 1: Update query**
```typescript
// Instead of querying profiles with year-scoped fields,
// query member_camp_years joined with profiles
const { data: campYears } = await supabase
  .from("member_camp_years")
  .select(`
    ticket_status, arrival_date, departure_date, wants_bike_rental,
    profile:profiles!inner(id, name, email, phone, emergency_contact_name, emergency_contact_phone)
  `)
  .eq("year", year);
```

**Step 2: Update row mapping to use new shape**

**Step 3: Commit**

```
refactor(export): use member_camp_years for sheets sync (WAFW-102)
```

---

### Task 8: Google contacts sync

**Files:**
- Modify: `src/app/(portal)/admin/contacts-sync/actions.ts`

**Summary:** Replace `.eq("is_attending_this_year", true)` with join on `member_camp_years`.

**Key changes:**
1. Query `member_camp_years` for current year, join profiles for contact info
2. Or use the `member_current_year` view

**Step 1: Update query**

**Step 2: Commit**

```
refactor(contacts): use member_camp_years for attending filter (WAFW-102)
```

---

### Task 9: Analytics — identifyFromDb

**Files:**
- Modify: `src/lib/analytics/identify-from-db.ts`

**Summary:** `identifyFromDb` currently reads `is_attending_this_year`, `is_build_week`, `ticket_status`, `years_attended` from profiles. These move to `member_camp_years`.

**Key changes:**
1. Remove year-scoped fields from the profiles query
2. Add parallel query for `member_camp_years` (current year)
3. Add query for years attended (all years)
4. Update traits object to use camp year data

**Step 1: Update queries**
```typescript
const [profileResult, campYearResult, yearsResult, duesResult, ...rest] = await Promise.all([
  supabase.from("profiles").select("email, first_name, last_name, ...").eq("id", userId).single(),
  supabase.from("member_camp_years").select("*").eq("user_id", userId).eq("year", currentYear).maybeSingle(),
  supabase.from("member_camp_years").select("year").eq("user_id", userId).order("year"),
  // ...existing queries
]);
```

**Step 2: Update traits**
```typescript
isAttendingThisYear: campYear !== null,
isBuildWeek: campYear?.is_build_week ?? false,
ticketStatus: campYear?.ticket_status,
yearsAttended: years?.map(r => r.year),
```

**Step 3: Commit**

```
refactor(analytics): read year-scoped traits from member_camp_years (WAFW-102)
```

---

### Task 10: Admin member API and shift components

**Files:**
- Modify: `src/app/api/admin/members/[id]/route.ts`
- Modify: `src/app/api/admin/members/route.ts`
- Modify: `src/components/admin/shift-gap-members.tsx`
- Modify: `src/components/admin/shift-day-planner-view.tsx`
- Modify: `src/components/admin/assign-member-modal.tsx`
- Modify: `src/components/admin/liability-alerts.tsx`

**Summary:** These all read year-scoped fields from profiles. Update to join `member_camp_years` or use the view.

**Key changes for admin member API:**
1. GET: parallel-fetch camp year data, merge into response
2. No PATCH changes needed (admin edit only touches profile-only fields like name/role)
3. `yearsAttended` in response: query from `member_camp_years`

**Key changes for shift components:**
- `arrival_date` and `departure_date` come from `member_camp_years` join
- These components receive data via props, so the parent query needs updating
- Check what parent page provides the data and update that query

**Step 1: Update admin member GET**

**Step 2: Update shift component parent queries**

**Step 3: Commit**

```
refactor(admin): update member API and shift components for camp years (WAFW-102)
```

---

### Task 11: Member rideshare page

**Files:**
- Modify: `src/app/(portal)/member/rideshare/page.tsx`

**Summary:** Currently queries `profiles.ticket_status` to check `hasTicket`. Move to `member_camp_years`.

**Key changes:**
```typescript
const currentYear = new Date().getFullYear();
const { data: campYear } = await supabase
  .from("member_camp_years")
  .select("ticket_status")
  .eq("user_id", user.id)
  .eq("year", currentYear)
  .maybeSingle();
const hasTicket = campYear?.ticket_status === "have_ticket";
```

**Step 1: Update query**

**Step 2: Commit**

```
refactor(rideshare): read ticket status from member_camp_years (WAFW-102)
```

---

### Task 12: Profile queries helper

**Files:**
- Modify: `src/lib/queries/profiles.ts`

**Summary:** `listProfiles` has an `isAttendingThisYear` filter. This needs to join `member_camp_years`.

**Key changes:**
1. Remove `isAttendingThisYear` filter from `listProfiles` (callers should query the view or join directly)
2. Or: add a new `listAttendingMembers()` that queries the view

**Step 1: Update or remove the filter**

**Step 2: Update callers**

**Step 3: Commit**

```
refactor(queries): update listProfiles for camp years (WAFW-102)
```

---

### Task 13: Profile form component

**Files:**
- Modify: `src/app/(portal)/member/profile/profile-form.tsx`
- Modify: `src/app/(portal)/member/profile/profile-form.test.tsx`

**Summary:** The form component receives profile data that now comes from two sources. The parent page needs to pass merged data. The form submits to the updated `updateProfile()` action which handles the split internally.

**Key changes:**
1. Parent page (`/member/profile/page.tsx`) merges profile + camp year data before passing to form
2. Form component itself may not need changes if props shape stays the same
3. `years_attended` field: switch from array input to read-only display (computed from camp years)

**Step 1: Update parent page data fetching**

**Step 2: Update form if needed**

**Step 3: Update tests**

**Step 4: Commit**

```
refactor(profile-form): merge camp year data in parent page (WAFW-102)
```

---

### Task 14: Application flow

**Files:**
- Modify: `src/app/(public)/apply/actions.ts` (if it writes ticket_status to profiles)
- Check: `src/app/api/admin/applications/[id]/route.ts` (approval flow — creates camp year row)

**Summary:** The application form stores `ticket_status` on the `applications` table (separate from profiles), so it likely doesn't need changes. But the **approval flow** should create a `member_camp_years` row when approving an applicant — this is one of the two creation triggers (the other being member RSVP).

**Key changes:**
1. On application approval: `upsertCampYear(supabase, userId, currentYear, {})` to create the attending row
2. Verify the apply form doesn't write ticket_status directly to profiles

**Step 1: Update approval flow**

**Step 2: Verify apply form**

**Step 3: Commit**

```
feat(applications): create camp year row on approval (WAFW-102)
```

---

### Task 15: Clean up and verify

**Files:**
- Delete: `supabase/migrations/00172_make_ticket_status_nullable.sql` (superseded by 00173)
- Modify: `src/lib/contracts/index.ts` (if ticket-status contract references profiles)

**Step 1: Revert migration 00172**
This migration is superseded by 00173. Remove the file.

**Step 2: Run full test suite**
Run: `pnpm test`
Expected: all tests pass

**Step 3: Run build**
Run: `pnpm run build`
Expected: no TypeScript errors related to removed columns

**Step 4: Run lint**
Run: `npx biome check`
Expected: clean

**Step 5: Final commit**

```
chore: clean up superseded migration, verify build (WAFW-102)
```

---

## File Impact Summary

| File | Change Type | Task |
|------|-------------|------|
| `supabase/migrations/00173_*.sql` | Create | 1 |
| `supabase/migrations/00172_*.sql` | Delete | 15 |
| `src/lib/queries/camp-years.ts` | Create | 2 |
| `src/lib/queries/index.ts` | Modify | 2 |
| `src/app/(portal)/member/profile/actions.ts` | Major refactor | 3 |
| `src/app/api/member/profile/route.ts` | Major refactor | 4 |
| `src/app/(portal)/admin/tickets/page.tsx` | Modify | 5 |
| `src/app/(portal)/admin/email/actions.ts` | Modify | 6 |
| `src/app/(portal)/admin/export/sheets-actions.ts` | Modify | 7 |
| `src/app/(portal)/admin/contacts-sync/actions.ts` | Modify | 8 |
| `src/lib/analytics/identify-from-db.ts` | Modify | 9 |
| `src/app/api/admin/members/[id]/route.ts` | Modify | 10 |
| `src/app/api/admin/members/route.ts` | Modify | 10 |
| `src/components/admin/shift-*.tsx` (4 files) | Modify | 10 |
| `src/app/(portal)/member/rideshare/page.tsx` | Modify | 11 |
| `src/lib/queries/profiles.ts` | Modify | 12 |
| `src/app/(portal)/member/profile/profile-form.tsx` | Modify | 13 |
| `src/types/database.types.ts` | Regenerated | 1 |
| `src/lib/drizzle/schema/schema.ts` | Regenerated | 1 |
| Test files (6+) | Modify | 3, 10, 13 |
