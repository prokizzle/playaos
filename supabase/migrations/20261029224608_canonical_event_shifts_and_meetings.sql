-- Add nullable event scope. Existing annual rows retain their current behavior
-- until the staged data backfill and consumer cutover.
-- These event-scope indexes and keys are applied transactionally with bounded lock/wall time.
-- Composite UNIQUE targets are required for tenant/event FKs and cannot be built concurrently here.
-- UNIQUE constraints cannot use NOT VALID; the migration bounds lock waits to 2s.
-- squawk-ignore-file require-concurrent-index-creation,disallowed-unique-constraint,constraint-missing-not-valid
SET lock_timeout = '2s';
SET statement_timeout = '30s';

ALTER TABLE public.shifts ADD COLUMN event_id uuid;
ALTER TABLE public.shift_signups ADD COLUMN event_id uuid;
ALTER TABLE public.meetings ADD COLUMN event_id uuid;
ALTER TABLE public.meeting_date_options ADD COLUMN event_id uuid;
ALTER TABLE public.meeting_rsvps ADD COLUMN event_id uuid;

ALTER TABLE public.shifts
  ADD CONSTRAINT shifts_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT shifts_event_same_org_fkey FOREIGN KEY (org_id, event_id)
    REFERENCES public.events(org_id, id) ON UPDATE CASCADE NOT VALID;

ALTER TABLE public.shift_signups
  ADD CONSTRAINT shift_signups_shift_same_event_fkey FOREIGN KEY (org_id, event_id, shift_id)
    REFERENCES public.shifts(org_id, event_id, id) ON DELETE CASCADE ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT shift_signups_participation_same_event_fkey FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;

ALTER TABLE public.meetings
  ADD CONSTRAINT meetings_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT meetings_event_same_org_fkey FOREIGN KEY (org_id, event_id)
    REFERENCES public.events(org_id, id) ON UPDATE CASCADE NOT VALID;

ALTER TABLE public.meeting_date_options
  ADD CONSTRAINT meeting_date_options_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT meeting_date_options_meeting_same_event_fkey FOREIGN KEY (org_id, event_id, meeting_id)
    REFERENCES public.meetings(org_id, event_id, id) ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;

ALTER TABLE public.meeting_rsvps
  ADD CONSTRAINT meeting_rsvps_meeting_same_event_fkey FOREIGN KEY (org_id, event_id, meeting_id)
    REFERENCES public.meetings(org_id, event_id, id) ON DELETE CASCADE ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT meeting_rsvps_date_option_same_event_fkey FOREIGN KEY (org_id, event_id, date_option_id)
    REFERENCES public.meeting_date_options(org_id, event_id, id) ON DELETE CASCADE ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT meeting_rsvps_participation_same_event_fkey FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;

CREATE OR REPLACE FUNCTION public.inherit_shift_signup_event_id()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_event_id uuid;
BEGIN
  SELECT event_id INTO parent_event_id FROM public.shifts WHERE org_id = NEW.org_id AND id = NEW.shift_id;
  IF FOUND AND NEW.event_id IS NOT NULL AND NEW.event_id IS DISTINCT FROM parent_event_id THEN
    RAISE EXCEPTION 'Shift signup event must match its shift event'
      USING ERRCODE = '23503', CONSTRAINT = 'shift_signups_shift_same_event_fkey';
  END IF;
  IF FOUND THEN NEW.event_id := parent_event_id; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER shift_signups_inherit_event_id
BEFORE INSERT OR UPDATE OF org_id, event_id, shift_id ON public.shift_signups
FOR EACH ROW EXECUTE FUNCTION public.inherit_shift_signup_event_id();

CREATE OR REPLACE FUNCTION public.inherit_meeting_date_option_event_id()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_event_id uuid;
BEGIN
  SELECT event_id INTO parent_event_id FROM public.meetings WHERE org_id = NEW.org_id AND id = NEW.meeting_id;
  IF FOUND AND NEW.event_id IS NOT NULL AND NEW.event_id IS DISTINCT FROM parent_event_id THEN
    RAISE EXCEPTION 'Meeting date option event must match its meeting event'
      USING ERRCODE = '23503', CONSTRAINT = 'meeting_date_options_meeting_same_event_fkey';
  END IF;
  IF FOUND THEN NEW.event_id := parent_event_id; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER meeting_date_options_inherit_event_id
BEFORE INSERT OR UPDATE OF org_id, event_id, meeting_id ON public.meeting_date_options
FOR EACH ROW EXECUTE FUNCTION public.inherit_meeting_date_option_event_id();

CREATE OR REPLACE FUNCTION public.inherit_meeting_rsvp_event_id()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_event_id uuid;
BEGIN
  SELECT event_id INTO parent_event_id FROM public.meetings WHERE org_id = NEW.org_id AND id = NEW.meeting_id;
  IF FOUND AND NEW.event_id IS NOT NULL AND NEW.event_id IS DISTINCT FROM parent_event_id THEN
    RAISE EXCEPTION 'Meeting RSVP event must match its meeting event'
      USING ERRCODE = '23503', CONSTRAINT = 'meeting_rsvps_meeting_same_event_fkey';
  END IF;
  IF FOUND THEN NEW.event_id := parent_event_id; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER meeting_rsvps_inherit_event_id
BEFORE INSERT OR UPDATE OF org_id, event_id, meeting_id ON public.meeting_rsvps
FOR EACH ROW EXECUTE FUNCTION public.inherit_meeting_rsvp_event_id();

CREATE INDEX shifts_org_event_date_idx ON public.shifts(org_id, event_id, shift_date);
CREATE INDEX shift_signups_org_event_user_idx ON public.shift_signups(org_id, event_id, user_id);
CREATE INDEX meetings_org_event_idx ON public.meetings(org_id, event_id);
CREATE INDEX meeting_date_options_org_event_meeting_idx ON public.meeting_date_options(org_id, event_id, meeting_id);
CREATE INDEX meeting_rsvps_org_event_user_idx ON public.meeting_rsvps(org_id, event_id, user_id);
