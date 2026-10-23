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
    WHEN 'standard' THEN 1647.00
    WHEN 'supporter' THEN 2647.00
    WHEN 'patron' THEN 3647.00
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
    WHEN 'standard' THEN 1847.00
    WHEN 'supporter' THEN 2847.00
    WHEN 'patron' THEN 3847.00
    WHEN 'rv_30amp' THEN 1600.00
    WHEN 'rv_50amp' THEN 1900.00
  END,
  2026
FROM fee_tiers ft WHERE ft.year = 2026;

-- Sample important dates
INSERT INTO important_dates (title, description, date, category, year, notify_days_before) VALUES
  ('Early Bird Ends', 'Last day for early bird pricing', '2026-01-31', 'dues', 2026, ARRAY[7, 3, 1]),
  ('Waiver Deadline', 'All waivers must be signed', '2026-02-15', 'documents', 2026, ARRAY[7, 3, 1]),
  ('Ticket Request Opens', 'Camp ticket allocation begins', '2026-03-01', 'tickets', 2026, ARRAY[7, 1]),
  ('Final Dues Deadline', 'Last day to pay dues', '2026-04-15', 'dues', 2026, ARRAY[14, 7, 3, 1]),
  ('Build Week Starts', 'Early arrival for build crew', '2026-08-23', 'event', 2026, ARRAY[30, 14, 7]),
  ('Gate Opens', 'Burning Man begins!', '2026-08-30', 'event', 2026, ARRAY[30, 14, 7, 1]);

-- Sample documents (camp contract + liability waiver are inserted from ./seeds/html_contracts.sql)
INSERT INTO documents (name, description, document_type, deadline, year) VALUES
  ('Code of Conduct', 'Camp code of conduct agreement', 'required', '2026-02-15', 2026),
  ('Photo Release', 'Permission to use photos', 'required', '2026-02-15', 2026),
  ('Survival Guide 2026', 'Essential camp information', 'resource', NULL, 2026),
  ('Kitchen Protocols', 'Food safety and kitchen procedures', 'resource', NULL, 2026),
  ('Shift Responsibilities', 'What to expect during your shifts', 'resource', NULL, 2026),
  ('Bike Rental Waiver 2026', 'Required for camp bike rentals', 'bike_waiver', NULL, 2026);

-- ============================================================================
-- E2E TEST USERS (worker-isolated for parallel Playwright execution)
-- ============================================================================
-- Each Playwright worker (0-3) gets its own set of users so parallel
-- password resets / sign-ins never collide.
--
-- UUID scheme:  e2e00000-0000-0000-{worker}-00000000000{slot}
--   worker 0000 = originals (backward-compatible)
--   worker 0001 = worker 1, etc.
--
-- Email scheme: {type}-w{worker}@waffles.local  (worker 0 has no suffix)
-- ============================================================================

DO $$
DECLARE
  w INT;
  worker_hex TEXT;
  base_users JSONB := '[
    {"slot": 1, "email_prefix": "e2e-test",           "name": "E2E Test User"},
    {"slot": 2, "email_prefix": "applicant-fresh",     "name": "Fresh Applicant"},
    {"slot": 3, "email_prefix": "applicant-draft",     "name": "Draft Applicant"},
    {"slot": 4, "email_prefix": "member-incomplete",   "name": "Incomplete Member"},
    {"slot": 5, "email_prefix": "member-complete",     "name": "Complete Member"},
    {"slot": 6, "email_prefix": "admin",               "name": "Admin User"},
    {"slot": 7, "email_prefix": "super-admin",         "name": "Super Admin User"}
  ]';
  u JSONB;
  user_id UUID;
  user_email TEXT;
  user_name TEXT;
BEGIN
  FOR w IN 0..3 LOOP
    worker_hex := lpad(w::text, 4, '0');

    FOR u IN SELECT * FROM jsonb_array_elements(base_users) LOOP
      user_id := ('e2e00000-0000-0000-' || worker_hex || '-00000000000' || (u->>'slot'))::uuid;
      IF w = 0 THEN
        user_email := (u->>'email_prefix') || '@waffles.local';
        user_name  := u->>'name';
      ELSE
        user_email := (u->>'email_prefix') || '-w' || w || '@waffles.local';
        user_name  := (u->>'name') || ' W' || w;
      END IF;

      INSERT INTO auth.users (
        id, instance_id, email, encrypted_password, email_confirmed_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        raw_app_meta_data, raw_user_meta_data, is_super_admin,
        created_at, updated_at, aud, role
      ) VALUES (
        user_id,
        '00000000-0000-0000-0000-000000000000',
        user_email,
        crypt('TestPassword123!', gen_salt('bf')),
        NOW(), '', '', '', '',
        '{"provider": "email", "providers": ["email"]}',
        jsonb_build_object('name', user_name),
        false, NOW(), NOW(), 'authenticated', 'authenticated'
      ) ON CONFLICT (id) DO NOTHING;
    END LOOP;
  END LOOP;
END $$;

-- ============================================================================
-- UPDATE PROFILES WITH CORRECT ROLES (all workers)
-- ============================================================================
-- Profiles were auto-created by trigger with role='applicant'
-- Now update to correct roles for each test user type.
-- Uses the UUID scheme: e2e00000-0000-0000-{worker}-00000000000{slot}

DO $$
DECLARE
  w INT;
  worker_hex TEXT;
BEGIN
  FOR w IN 0..3 LOOP
    worker_hex := lpad(w::text, 4, '0');

    -- Incomplete member (slot 4)
    UPDATE profiles SET role = 'member', status = 'active'
    WHERE id = ('e2e00000-0000-0000-' || worker_hex || '-000000000004')::uuid;

    -- Complete member (slot 5) — fully onboarded, bypasses all gates
    UPDATE profiles SET
      role = 'member', status = 'active',
      first_name = 'Complete',
      last_name = 'Member',
      phone = '555-555-0005',
      emergency_contact = 'Emergency Contact: 555-555-9999',
      emergency_contact_name = 'Emergency Contact',
      emergency_contact_phone = '555-555-9999',
      birthday = '1990-01-15',
      year_joined = 2024,
      dietary_restrictions = ARRAY['vegetarian'],
      tshirt_size = 'M',
      onboarding_password_done = true
    WHERE id = ('e2e00000-0000-0000-' || worker_hex || '-000000000005')::uuid;

    -- Camp year for complete member (slot 5) — attending, shelter wizard done
    INSERT INTO member_camp_years (user_id, year, arrival_date, departure_date, transport_mode, attendance_response, shelter_wizard_done)
    VALUES (
      ('e2e00000-0000-0000-' || worker_hex || '-000000000005')::uuid,
      2026, '2026-08-28', '2026-09-02', 'personal_vehicle', 'attending', true
    ) ON CONFLICT (user_id, year) DO UPDATE SET
      attendance_response = EXCLUDED.attendance_response,
      shelter_wizard_done = EXCLUDED.shelter_wizard_done,
      transport_mode = EXCLUDED.transport_mode;
    -- Historical years for complete member
    INSERT INTO member_camp_years (user_id, year)
    VALUES
      (('e2e00000-0000-0000-' || worker_hex || '-000000000005')::uuid, 2024),
      (('e2e00000-0000-0000-' || worker_hex || '-000000000005')::uuid, 2025)
    ON CONFLICT (user_id, year) DO NOTHING;

    -- Admin (slot 6)
    UPDATE profiles SET
      role = 'admin', status = 'active',
      phone = '555-555-0006',
      year_joined = 2020,
      admin_roles = ARRAY['finance', 'operations', 'membership', 'scholarship']
    WHERE id = ('e2e00000-0000-0000-' || worker_hex || '-000000000006')::uuid;

    -- Camp year for admin (slot 6)
    INSERT INTO member_camp_years (user_id, year)
    VALUES (('e2e00000-0000-0000-' || worker_hex || '-000000000006')::uuid, 2026)
    ON CONFLICT (user_id, year) DO NOTHING;

    -- Super admin (slot 7) — role is 'admin', super_admin is an admin_role
    UPDATE profiles SET
      role = 'admin', status = 'active',
      admin_roles = ARRAY['super_admin'],
      phone = '555-555-0007',
      year_joined = 2018
    WHERE id = ('e2e00000-0000-0000-' || worker_hex || '-000000000007')::uuid;

    -- Camp year for super admin (slot 7)
    INSERT INTO member_camp_years (user_id, year)
    VALUES (('e2e00000-0000-0000-' || worker_hex || '-000000000007')::uuid, 2026)
    ON CONFLICT (user_id, year) DO NOTHING;
  END LOOP;
END $$;

-- ============================================================================
-- CREATE RELATED RECORDS FOR TEST USERS (all workers)
-- ============================================================================

DO $$
DECLARE
  w INT;
  worker_hex TEXT;
BEGIN
  FOR w IN 0..3 LOOP
    worker_hex := lpad(w::text, 4, '0');

    -- Draft application for applicant-draft (slot 3)
    INSERT INTO applications (
      user_id, year, status, draft_step, how_heard, burning_man_before,
      created_at, updated_at
    ) VALUES (
      ('e2e00000-0000-0000-' || worker_hex || '-000000000003')::uuid,
      2026, 'draft', 2, 'Friend told me about it', true, NOW(), NOW()
    ) ON CONFLICT (user_id, year) DO NOTHING;

    -- Approved application for complete member (slot 5)
    INSERT INTO applications (
      user_id, year, status, how_heard, burning_man_before,
      shelter_type, ticket_status, build_available, strike_available,
      agrees_to_principles, submitted_at, decision, decision_made_at,
      created_at, updated_at
    ) VALUES (
      ('e2e00000-0000-0000-' || worker_hex || '-000000000005')::uuid,
      2025, 'approved', 'Returning member', true,
      'shiftpod_tent', 'have_ticket', true, false, true,
      '2025-02-01 12:00:00+00', 'approved', '2025-02-15 12:00:00+00',
      '2025-02-01 12:00:00+00', '2025-02-15 12:00:00+00'
    ) ON CONFLICT (user_id, year) DO NOTHING;
  END LOOP;
END $$;

-- ============================================================================
-- FAKE MEMBER PROFILES (for screenshots / local dev — NO real PII)
-- ============================================================================
-- Creates auth.users entries (trigger auto-creates profiles), then updates
-- profiles with realistic data for UI screenshots and local testing.
--
-- UUID scheme: aaaaaaaa-bbbb-cccc-dddd-{sequential}
-- All emails use @waffles.local domain.

DO $$
DECLARE
  fake_users JSONB := '[
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000001", "email": "maya.chen@waffles.local",        "first": "Maya",     "last": "Chen",       "playa": "Sparkle Cat",     "city": "San Francisco, CA", "bio": "Fire spinner and LED artist. Third year at Waffles & House!", "transport": "personal_vehicle", "tshirt": "S",  "diet": ["vegetarian"],          "year_joined": 2024, "years": [2024, 2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000002", "email": "alex.rivera@waffles.local",      "first": "Alex",     "last": "Rivera",     "playa": "DJ Dusty",        "city": "Austin, TX",        "bio": "Music producer and sunrise DJ. Bringing the bass to the playa.", "transport": "burner_bus",        "tshirt": "L",  "diet": [],                      "year_joined": 2022, "years": [2022, 2023, 2024, 2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000003", "email": "jordan.patel@waffles.local",     "first": "Jordan",   "last": "Patel",      "playa": "Pixel",           "city": "Portland, OR",      "bio": "Software engineer by day, interactive art builder by night.", "transport": "personal_vehicle", "tshirt": "M",  "diet": ["gluten-free"],         "year_joined": 2023, "years": [2023, 2024, 2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000004", "email": "sam.okafor@waffles.local",       "first": "Sam",      "last": "Okafor",     "playa": "Chef Blaze",      "city": "Chicago, IL",       "bio": "Professional chef. I keep the camp fed and happy!", "transport": "rv",               "tshirt": "XL", "diet": [],                      "year_joined": 2021, "years": [2021, 2022, 2023, 2024, 2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000005", "email": "luna.martinez@waffles.local",    "first": "Luna",     "last": "Martinez",   "playa": "Moon Beam",       "city": "Denver, CO",        "bio": "Yoga instructor and sound healer. Namaste, dusty humans.", "transport": "burner_air",       "tshirt": "S",  "diet": ["vegan"],               "year_joined": 2025, "years": [2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000006", "email": "kai.nakamura@waffles.local",     "first": "Kai",      "last": "Nakamura",   "playa": "Neon Tiger",      "city": "Seattle, WA",       "bio": "Visual artist and camp decorator. Making our space beautiful.", "transport": "personal_vehicle", "tshirt": "M",  "diet": [],                      "year_joined": 2023, "years": [2023, 2024, 2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000007", "email": "riley.thompson@waffles.local",   "first": "Riley",    "last": "Thompson",   "playa": "Wrench",          "city": "Oakland, CA",       "bio": "Build week captain. Give me a hammer and I am happy.", "transport": "personal_vehicle", "tshirt": "L",  "diet": ["dairy-free"],          "year_joined": 2020, "years": [2020, 2022, 2023, 2024, 2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000008", "email": "avery.washington@waffles.local",  "first": "Avery",    "last": "Washington", "playa": null,              "city": "New York, NY",      "bio": "First year! So excited to join the waffle family.", "transport": null,               "tshirt": null, "diet": [],                      "year_joined": 2026, "years": []},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000009", "email": "dakota.singh@waffles.local",     "first": "Dakota",   "last": "Singh",      "playa": "Chai Wallah",     "city": "Los Angeles, CA",   "bio": "Tea service and late-night chai. Find me at the chai station.", "transport": "personal_vehicle", "tshirt": "M",  "diet": [],                      "year_joined": 2022, "years": [2022, 2023, 2024, 2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000010", "email": "morgan.dubois@waffles.local",    "first": "Morgan",   "last": "Dubois",     "playa": "Compass Rose",    "city": "Miami, FL",         "bio": "Navigator and logistics wizard. I make sure everything gets there.", "transport": "burner_air",       "tshirt": "L",  "diet": ["pescatarian"],         "year_joined": 2024, "years": [2024, 2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000011", "email": "casey.flynn@waffles.local",      "first": "Casey",    "last": "Flynn",      "playa": "Giggles",         "city": "Nashville, TN",     "bio": "Camp morale officer and professional hugger.", "transport": "burner_bus",        "tshirt": "S",  "diet": [],                      "year_joined": 2024, "years": [2024, 2025]},
    {"id": "aaaaaaaa-bbbb-cccc-dddd-000000000012", "email": "rowan.kim@waffles.local",        "first": "Rowan",    "last": "Kim",        "playa": "Voltage",         "city": "Phoenix, AZ",       "bio": "Electrical engineer. I wire the lights and keep the power flowing.", "transport": "personal_vehicle", "tshirt": "M",  "diet": ["kosher"],              "year_joined": 2021, "years": [2021, 2023, 2024, 2025]}
  ]';
  u JSONB;
  u_id UUID;
  u_transport transport_mode;
  yr INT;
BEGIN
  FOR u IN SELECT * FROM jsonb_array_elements(fake_users) LOOP
    u_id := (u->>'id')::uuid;

    -- Create auth user (trigger auto-creates profile)
    INSERT INTO auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      raw_app_meta_data, raw_user_meta_data, is_super_admin,
      created_at, updated_at, aud, role
    ) VALUES (
      u_id,
      '00000000-0000-0000-0000-000000000000',
      u->>'email',
      crypt('TestPassword123!', gen_salt('bf')),
      NOW(), '', '', '', '',
      '{"provider": "email", "providers": ["email"]}',
      jsonb_build_object('name', (u->>'first') || ' ' || (u->>'last')),
      false, NOW(), NOW(), 'authenticated', 'authenticated'
    ) ON CONFLICT (id) DO NOTHING;

    -- Cast transport_mode (may be null)
    IF u->>'transport' IS NOT NULL THEN
      u_transport := (u->>'transport')::transport_mode;
    ELSE
      u_transport := NULL;
    END IF;

    -- Update profile with details
    UPDATE profiles SET
      role = 'member',
      status = 'active',
      first_name = u->>'first',
      last_name = u->>'last',
      playa_name = u->>'playa',
      home_city = u->>'city',
      bio = u->>'bio',
      tshirt_size = u->>'tshirt',
      dietary_restrictions = ARRAY(SELECT jsonb_array_elements_text(u->'diet')),
      year_joined = (u->>'year_joined')::int,
      phone = '555-' || lpad(floor(random() * 10000)::text, 4, '0'),
      emergency_contact_name = 'Emergency Contact',
      emergency_contact_phone = '555-' || lpad(floor(random() * 10000)::text, 4, '0')
    WHERE id = u_id;

    -- Insert historical camp years
    FOR yr IN SELECT jsonb_array_elements_text(u->'years')::int LOOP
      INSERT INTO member_camp_years (user_id, year)
      VALUES (u_id, yr)
      ON CONFLICT (user_id, year) DO NOTHING;
    END LOOP;

    -- Insert current year camp year with travel details
    INSERT INTO member_camp_years (user_id, year, arrival_date, departure_date, transport_mode)
    VALUES (u_id, 2026, '2026-08-28', '2026-09-02', u_transport)
    ON CONFLICT (user_id, year) DO UPDATE SET
      arrival_date = EXCLUDED.arrival_date,
      departure_date = EXCLUDED.departure_date,
      transport_mode = EXCLUDED.transport_mode;
  END LOOP;
END $$;

-- ============================================================================
-- BIKE INTEREST E2E FIXTURES (worker 0, year 2026)
-- ============================================================================
-- Ensures we always have one unanswered, one yes+ebike, one yes+pedal, one
-- explicit no for downstream E2E tests (modal-on-login + admin nudge flows).
--
-- Mapping:
--   member-incomplete (slot 4)             → NULL (unanswered, but NOT a
--                                              nudge target — slot 4 fails
--                                              the onboarding-completeness
--                                              predicate by design and is
--                                              not used by bike-interest
--                                              E2E specs)
--   member-complete   (slot 5)             → TRUE + 'ebike' (modal/survey
--                                              and admin-nudge specs reset
--                                              this row per-worker)
--   fake member: Alex Rivera (...0002)     → TRUE + 'pedal'
--   fake member: Jordan Patel (...0003)    → FALSE + NULL
--
-- Note: Only worker 0 gets pre-seeded bike states. Other workers must seed
-- via `resetBikeState()` in the E2E specs to test the modal-trigger or
-- pre-fill flows (BikeInterestModalGate only renders when a row exists
-- with wants_bike_rental IS NULL — a missing row returns null).
-- ============================================================================

-- Slot 4 (member-incomplete) — unanswered row for visual fixtures only;
-- intentionally not eligible for the admin nudge flow (incomplete profile).
INSERT INTO member_camp_years (user_id, year, attendance_response, wants_bike_rental, bike_type_preference)
VALUES (
  'e2e00000-0000-0000-0000-000000000004'::uuid,
  2026, 'attending', NULL, NULL
)
ON CONFLICT (user_id, year) DO UPDATE SET
  attendance_response = EXCLUDED.attendance_response,
  wants_bike_rental = NULL,
  bike_type_preference = NULL;

-- Slot 5 (member-complete) — yes + ebike
INSERT INTO member_camp_years (user_id, year, attendance_response, wants_bike_rental, bike_type_preference)
VALUES (
  'e2e00000-0000-0000-0000-000000000005'::uuid,
  2026, 'attending', TRUE, 'ebike'
)
ON CONFLICT (user_id, year) DO UPDATE SET
  attendance_response = EXCLUDED.attendance_response,
  wants_bike_rental = TRUE,
  bike_type_preference = 'ebike';

-- Fake member: Alex Rivera — yes + pedal
UPDATE member_camp_years
SET wants_bike_rental = TRUE,
    bike_type_preference = 'pedal'
WHERE user_id = 'aaaaaaaa-bbbb-cccc-dddd-000000000002'::uuid
  AND year = 2026;

-- Fake member: Jordan Patel — explicit no
UPDATE member_camp_years
SET wants_bike_rental = FALSE,
    bike_type_preference = NULL
WHERE user_id = 'aaaaaaaa-bbbb-cccc-dddd-000000000003'::uuid
  AND year = 2026;
