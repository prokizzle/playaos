-- Preserve legacy NULL-event rows while validating RSVP options against their meeting.
SET lock_timeout = '2s';
SET statement_timeout = '30s';
-- squawk-ignore-file constraint-missing-not-valid

CREATE OR REPLACE FUNCTION public.inherit_meeting_rsvp_event_id()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_event_id uuid;
  option_meeting_id uuid;
  option_event_id uuid;
BEGIN
  SELECT event_id INTO parent_event_id
  FROM public.meetings
  WHERE org_id = NEW.org_id AND id = NEW.meeting_id;

  IF FOUND THEN
    IF NEW.event_id IS NOT NULL AND NEW.event_id IS DISTINCT FROM parent_event_id THEN
      RAISE EXCEPTION 'Meeting RSVP event must match its meeting event'
        USING ERRCODE = '23503', CONSTRAINT = 'meeting_rsvps_meeting_same_event_fkey';
    END IF;
    NEW.event_id := parent_event_id;
  END IF;

  IF NEW.date_option_id IS NOT NULL THEN
    SELECT meeting_id, event_id INTO option_meeting_id, option_event_id
    FROM public.meeting_date_options
    WHERE org_id = NEW.org_id AND id = NEW.date_option_id;

    IF FOUND AND (option_meeting_id IS DISTINCT FROM NEW.meeting_id
      OR option_event_id IS DISTINCT FROM NEW.event_id) THEN
      RAISE EXCEPTION 'Meeting RSVP date option must match its meeting and event'
        USING ERRCODE = '23503', CONSTRAINT = 'meeting_rsvps_date_option_same_event_fkey';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER meeting_rsvps_inherit_event_id ON public.meeting_rsvps;
CREATE TRIGGER meeting_rsvps_inherit_event_id
  BEFORE INSERT OR UPDATE OF org_id, event_id, meeting_id, date_option_id ON public.meeting_rsvps
  FOR EACH ROW EXECUTE FUNCTION public.inherit_meeting_rsvp_event_id();
