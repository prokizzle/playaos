-- playa-0i3qp.24 follow-up: backfill admin edits that landed only in member_camp_years
-- onto the year's main event, so the interim read fallback in
-- packages/portal-data/src/dustjunkie/interest.ts can be removed.
--
-- NOT a migration. Do not copy into supabase/migrations. Running this against
-- production needs the user's explicit approval at apply time.
--
-- Scope: the year's main event, meaning exactly one legacy_camp_year_details row
-- for (org_id, source_year), and only for members who already have a participation
-- in it. No participation is created.
-- Precedence matches the read fallback: the member_camp_years value is copied only
-- when the event-side value is missing or the year row is strictly newer.
-- Idempotent: a row is written only when its value differs from the year row, so a
-- second run copies nothing.
--
-- The script ends with ROLLBACK so a run is a dry run by default. Read the
-- RETURNING counts, then change the last line to COMMIT to apply.

BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '120s';
-- Block concurrent writers for the run, so a member or admin edit cannot land between the
-- snapshots below and the writes that act on them. member_camp_years is the source and is locked
-- first, the order admin edits write in. EXCLUSIVE also blocks SELECT ... FOR UPDATE, so an admin
-- edit waits before taking row locks instead of deadlocking with this script. Plain reads are
-- unaffected; lock_timeout bounds the wait.
LOCK TABLE public.member_camp_years, public.event_participations, public.camp_participation_details IN EXCLUSIVE MODE;

CREATE TEMP TABLE main_event_year ON COMMIT DROP AS
SELECT l.org_id, l.event_id, l.source_year
FROM public.legacy_camp_year_details l
WHERE (
  SELECT count(*)
  FROM public.legacy_camp_year_details l2
  WHERE l2.org_id = l.org_id AND l2.source_year = l.source_year
) = 1;

-- 1. Bike interest -> camp_participation_details
WITH src AS (
  SELECT ep.org_id, ep.event_id, ep.id AS participation_id, m.wants_bike_rental, m.bike_type_preference
  FROM main_event_year main
  JOIN public.event_participations ep
    ON ep.org_id = main.org_id AND ep.event_id = main.event_id
  JOIN public.member_camp_years m
    ON m.org_id = ep.org_id AND m.user_id = ep.profile_id AND m.year = main.source_year
  LEFT JOIN public.camp_participation_details d
    ON d.org_id = ep.org_id AND d.event_id = ep.event_id AND d.participation_id = ep.id
  WHERE m.wants_bike_rental IS NOT NULL
    AND (d.wants_bike_rental IS DISTINCT FROM m.wants_bike_rental
      OR d.bike_type_preference IS DISTINCT FROM m.bike_type_preference)
    AND (d.wants_bike_rental IS NULL OR m.updated_at > d.updated_at)
),
written AS (
  INSERT INTO public.camp_participation_details
    (org_id, event_id, participation_id, wants_bike_rental, bike_type_preference)
  SELECT org_id, event_id, participation_id, wants_bike_rental, bike_type_preference
  FROM src
  ON CONFLICT (org_id, event_id, participation_id) DO UPDATE
    SET wants_bike_rental = EXCLUDED.wants_bike_rental,
        bike_type_preference = EXCLUDED.bike_type_preference,
        updated_at = now()
  RETURNING 1
)
SELECT 'bike_interest' AS backfill, count(*) AS rows_written FROM written;

-- 2. Attendance, arrival and departure -> event_participations, in ONE statement.
-- Every decision reads the row's original updated_at. Separate UPDATEs would not
-- work: the moddatetime trigger bumps updated_at on the first, so a later "year
-- row is newer" check would then skip rows.
-- Arrival and departure are taken only as a pair that satisfies
-- event_participations_dates_check (arrival_date <= departure_date); a pair that
-- would violate it is left as is and counted in skipped_dates, while attendance
-- on the same row is still copied.
CREATE TEMP TABLE date_pairs ON COMMIT DROP AS
WITH raw AS (
  SELECT
    ep.id,
    ep.arrival_date AS ep_arrival,
    ep.departure_date AS ep_departure,
    m.attendance_response AS year_attendance,
    m.arrival_date AS year_arrival,
    m.departure_date AS year_departure,
    (m.attendance_response IN ('attending', 'not_attending', 'undecided')
      AND ep.attendance_response IS DISTINCT FROM m.attendance_response
      AND (ep.attendance_response IS NULL OR m.updated_at > ep.updated_at)) AS take_attendance,
    (m.arrival_date IS NOT NULL
      AND ep.arrival_date IS DISTINCT FROM m.arrival_date
      AND (ep.arrival_date IS NULL OR m.updated_at > ep.updated_at)) AS take_arrival,
    (m.departure_date IS NOT NULL
      AND ep.departure_date IS DISTINCT FROM m.departure_date
      AND (ep.departure_date IS NULL OR m.updated_at > ep.updated_at)) AS take_departure
  FROM main_event_year main
  JOIN public.event_participations ep
    ON ep.org_id = main.org_id AND ep.event_id = main.event_id
  JOIN public.member_camp_years m
    ON m.org_id = ep.org_id AND m.user_id = ep.profile_id AND m.year = main.source_year
),
merged AS (
  SELECT
    raw.*,
    CASE WHEN take_arrival THEN year_arrival ELSE ep_arrival END AS new_arrival,
    CASE WHEN take_departure THEN year_departure ELSE ep_departure END AS new_departure
  FROM raw
)
SELECT
  merged.*,
  (take_arrival OR take_departure) AS wants_dates,
  (new_arrival IS NULL OR new_departure IS NULL OR new_arrival <= new_departure) AS dates_ok
FROM merged;

WITH written AS (
  UPDATE public.event_participations ep
  SET attendance_response = CASE WHEN p.take_attendance THEN p.year_attendance ELSE ep.attendance_response END,
      arrival_date = CASE WHEN p.wants_dates AND p.dates_ok THEN p.new_arrival ELSE ep.arrival_date END,
      departure_date = CASE WHEN p.wants_dates AND p.dates_ok THEN p.new_departure ELSE ep.departure_date END
  FROM date_pairs p
  WHERE ep.id = p.id AND (p.take_attendance OR (p.wants_dates AND p.dates_ok))
  RETURNING p.take_attendance, p.take_arrival AND p.dates_ok AS arrival, p.take_departure AND p.dates_ok AS departure
)
SELECT
  'attendance_and_dates' AS backfill,
  count(*) FILTER (WHERE take_attendance) AS attendance_written,
  count(*) FILTER (WHERE arrival) AS arrival_written,
  count(*) FILTER (WHERE departure) AS departure_written,
  (SELECT count(*) FROM date_pairs WHERE wants_dates AND NOT dates_ok) AS skipped_dates
FROM written;

ROLLBACK;
