-- playa-0i3qp.11.60: a status-only participation update must not win the ADR-128 annual carry.
--
-- The carry rule compares member_camp_years.updated_at with event_participations.updated_at to
-- decide whether an annual answer is newer than the event's. `handle_updated_at` (moddatetime)
-- moves updated_at on every UPDATE, so an organizer decision or a registration status change made
-- the event's attendance and dates look newer than an annual answer the mirror had not carried yet.
--
-- fields_updated_at moves only when attendance_response, arrival_date or departure_date changes,
-- and the carry rule compares it instead. updated_at keeps its meaning (any change to the row).
-- camp_participation_details keeps its own updated_at, which status changes never touch.
SET lock_timeout = '2s';
-- The backfill below rewrites every participation row once (227 in production on 2026-11-09).
SET statement_timeout = '20s';

-- now() is stable, so PostgreSQL 17 stores the default once (no table rewrite) and every existing
-- row reads the migration's time until the backfill sets its real stamp.
ALTER TABLE public.event_participations
  ADD COLUMN fields_updated_at timestamptz NOT NULL DEFAULT now();

-- Backfill without moving updated_at: the moddatetime trigger would stamp every row with now().
-- The migration runner wraps this file in one transaction, so DISABLE, the backfill and ENABLE commit
-- or roll back together: a failure cannot leave handle_updated_at off. ADD COLUMN holds ACCESS
-- EXCLUSIVE on event_participations until commit (DISABLE TRIGGER itself takes SHARE ROW EXCLUSIVE),
-- so participation reads and writes wait for the backfill. That is a full-table UPDATE, acceptable at
-- production's row count.
ALTER TABLE public.event_participations DISABLE TRIGGER handle_updated_at;
UPDATE public.event_participations SET fields_updated_at = updated_at;
ALTER TABLE public.event_participations ENABLE TRIGGER handle_updated_at;

COMMENT ON COLUMN public.event_participations.fields_updated_at IS
  'When attendance_response, arrival_date or departure_date last changed. The ADR-128 annual carry compares this, not updated_at, so a status-only update never outranks a newer annual answer (playa-0i3qp.11.60).';

-- Keeps the stamp on a status-only update (including an explicit write of the column) and moves
-- it when any of the three carried fields changes.
CREATE FUNCTION public.event_participations_fields_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (NEW.attendance_response, NEW.arrival_date, NEW.departure_date)
     IS DISTINCT FROM (OLD.attendance_response, OLD.arrival_date, OLD.departure_date) THEN
    NEW.fields_updated_at := now();
  ELSE
    NEW.fields_updated_at := OLD.fields_updated_at;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.event_participations_fields_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER event_participations_fields_updated_at
  BEFORE UPDATE ON public.event_participations
  FOR EACH ROW EXECUTE FUNCTION public.event_participations_fields_updated_at();
