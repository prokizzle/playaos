SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.95: give legacy Givebutter widgets the event their camp year became.
--
-- Widgets written before event attribution carry event_id NULL and a year. Every event-scoped
-- reader (member pay-dues, payments, admin widget settings, onboarding progress) reads
-- event_id = E, so a backfilled main event found none of its source year's widgets. This sets
-- event_id from legacy_camp_year_details, which is the migration's end state rather than another
-- read-side fallback.
--
-- A row moves only when:
--   - exactly one legacy_camp_year_details row maps its (org, year), so the event is not a guess;
--   - no widget for that event already has its (category, tier_key), which the
--     givebutter_widgets_event_category_tier_key index would refuse. Such a row is left alone,
--     never failed: the event's own widget already wins on every reader.
-- legacy_camp_year_details is keyed (org_id, event_id), so an event has one source year and two
-- rows moved by this statement cannot collide with each other. year is kept as provenance; no
-- event reader filters on it. Rerunning moves nothing, because a moved row no longer has event_id
-- NULL.
--
-- The embed dues config (playa-0i3qp.11.94) must be deployed first: before it, the embed read only
-- event_id IS NULL widgets and would lose these rows.

WITH single_event_year AS (
  SELECT org_id, source_year, (array_agg(event_id))[1] AS event_id
  FROM public.legacy_camp_year_details
  GROUP BY org_id, source_year
  HAVING count(*) = 1
)
UPDATE public.givebutter_widgets AS w
SET event_id = s.event_id
FROM single_event_year AS s
WHERE w.event_id IS NULL
  AND w.org_id = s.org_id
  AND w.year = s.source_year
  AND NOT EXISTS (
    SELECT 1
    FROM public.givebutter_widgets AS e
    WHERE e.org_id = w.org_id
      AND e.event_id = s.event_id
      AND e.category = w.category
      AND e.tier_key = w.tier_key
  );
