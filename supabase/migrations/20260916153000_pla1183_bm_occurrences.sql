-- PLA-1183: denormalized BM event occurrences for mobile / PowerSync-shaped reads.
-- Source of truth remains bm_events.occurrence_set (PLA-989); rebuilt transactionally on event sync.

set lock_timeout = '2s';
set statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS public.bm_occurrences (
  event_uid text NOT NULL,
  year integer NOT NULL,
  start_time timestamptz NOT NULL,
  end_time timestamptz NOT NULL,
  date date NOT NULL,
  PRIMARY KEY (event_uid, year, start_time),
  CONSTRAINT bm_occurrences_event_fk
    FOREIGN KEY (event_uid, year)
    REFERENCES public.bm_events (uid, year)
    ON DELETE CASCADE
);

-- PK already covers (event_uid, year) leftmost prefix; date indexes serve calendar queries.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_occurrences_date
  ON public.bm_occurrences (date);

-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_occurrences_year_date
  ON public.bm_occurrences (year, date);

ALTER TABLE public.bm_occurrences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bm_occurrences_select ON public.bm_occurrences;
CREATE POLICY bm_occurrences_select ON public.bm_occurrences
  FOR SELECT TO public
  USING (true);

-- Match bm_events grant posture: no write grants for browser roles.
REVOKE ALL ON public.bm_occurrences FROM anon, authenticated;
GRANT SELECT (
  event_uid, year, start_time, end_time, date
) ON public.bm_occurrences TO anon, authenticated;
GRANT ALL ON public.bm_occurrences TO service_role;

-- Safe cast so one bad occurrence_set entry cannot abort the year rebuild.
CREATE OR REPLACE FUNCTION public._bm_safe_timestamptz(p text)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF p IS NULL OR p !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}' THEN
    RETURN NULL;
  END IF;
  RETURN p::timestamptz;
EXCEPTION
  WHEN others THEN
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public._bm_safe_timestamptz(text) FROM PUBLIC, anon, authenticated;

-- Drop any earlier payload-driven overload from preview applies of this migration.
DROP FUNCTION IF EXISTS public.rebuild_bm_occurrences(integer, jsonb);

-- Atomic year rebuild from bm_events (authoritative after upsert), not from the API payload.
CREATE OR REPLACE FUNCTION public.rebuild_bm_occurrences(p_year integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inserted integer := 0;
BEGIN
  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'invalid bm occurrence year: %', p_year;
  END IF;

  -- Serialize rebuilds for the same year so overlapping bm_sync jobs cannot leave
  -- occurrences from an older payload while bm_events already reflects a newer one.
  PERFORM pg_advisory_xact_lock(hashtext('rebuild_bm_occurrences:' || p_year::text));

  DELETE FROM public.bm_occurrences WHERE year = p_year;

  INSERT INTO public.bm_occurrences (event_uid, year, start_time, end_time, date)
  SELECT DISTINCT ON (event_uid, year, start_time)
    event_uid,
    year,
    start_time,
    end_time,
    COALESCE(
      NULLIF(substring(start_raw from 1 for 10), '')::date,
      (start_time AT TIME ZONE 'UTC')::date
    )
  FROM (
    SELECT
      e.uid AS event_uid,
      e.year,
      occ->>'start_time' AS start_raw,
      public._bm_safe_timestamptz(occ->>'start_time') AS start_time,
      public._bm_safe_timestamptz(occ->>'end_time') AS end_time
    FROM public.bm_events AS e
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(e.occurrence_set, '[]'::jsonb)) AS occ
    WHERE e.year = p_year
  ) AS parsed
  WHERE start_time IS NOT NULL AND end_time IS NOT NULL
  ORDER BY event_uid, year, start_time, end_time DESC;

  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.rebuild_bm_occurrences(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rebuild_bm_occurrences(integer) TO service_role;
