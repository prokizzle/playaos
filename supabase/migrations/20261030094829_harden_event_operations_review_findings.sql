-- Close the nullable-event integrity gaps found during review while preserving
-- existing NULL-event rows as organization-scoped legacy records.
SET lock_timeout = '2s';
SET statement_timeout = '30s';
-- squawk-ignore-file require-concurrent-index-creation,require-concurrent-index-deletion,constraint-missing-not-valid,disallowed-unique-constraint

-- Existing shelter writers omit event_id. Inherit it from the placement before
-- constraints run; legacy shelters still produce NULL-event assignments.
CREATE FUNCTION public.inherit_shelter_assignment_event_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  shelter_event_id uuid;
BEGIN
  SELECT event_id INTO shelter_event_id
  FROM public.shelters
  WHERE org_id = NEW.org_id AND id = NEW.shelter_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.event_id IS NOT NULL AND NEW.event_id IS DISTINCT FROM shelter_event_id THEN
    RAISE EXCEPTION 'Shelter assignment event must match its shelter event'
      USING ERRCODE = '23503', CONSTRAINT = 'shelter_assignments_shelter_same_event_fkey';
  END IF;

  NEW.event_id := shelter_event_id;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.inherit_shelter_assignment_event_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inherit_shelter_assignment_event_id() TO service_role;
CREATE TRIGGER shelter_assignments_inherit_event_id
  BEFORE INSERT OR UPDATE OF org_id, event_id, shelter_id ON public.shelter_assignments
  FOR EACH ROW EXECUTE FUNCTION public.inherit_shelter_assignment_event_id();

-- Keep legacy child references tenant-safe when event_id is NULL. These
-- organization-only keys complement, rather than replace, same-event keys.
ALTER TABLE public.shift_types
  ADD CONSTRAINT shift_types_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE public.shifts
  ADD CONSTRAINT shifts_org_id_id_key UNIQUE (org_id, id),
  DROP CONSTRAINT shifts_shift_type_id_fkey,
  ADD CONSTRAINT shifts_type_same_org_fkey FOREIGN KEY (org_id, shift_type_id)
    REFERENCES public.shift_types(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.shift_signups
  DROP CONSTRAINT shift_signups_shift_id_fkey,
  DROP CONSTRAINT shift_signups_user_id_fkey,
  ADD CONSTRAINT shift_signups_shift_same_org_fkey FOREIGN KEY (org_id, shift_id)
    REFERENCES public.shifts(org_id, id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT shift_signups_actor_same_org_fkey FOREIGN KEY (org_id, signed_up_by_user_id)
    REFERENCES public.profiles(org_id, id) NOT VALID,
  ADD CONSTRAINT shift_signups_user_same_org_fkey FOREIGN KEY (org_id, user_id)
    REFERENCES public.profiles(org_id, id) ON DELETE CASCADE NOT VALID;

ALTER TABLE public.meetings
  ADD CONSTRAINT meetings_org_id_id_key UNIQUE (org_id, id),
  DROP CONSTRAINT meetings_created_by_fkey,
  ADD CONSTRAINT meetings_creator_same_org_fkey FOREIGN KEY (org_id, created_by)
    REFERENCES public.profiles(org_id, id) NOT VALID;
ALTER TABLE public.meeting_date_options
  ADD CONSTRAINT meeting_date_options_org_id_id_key UNIQUE (org_id, id),
  DROP CONSTRAINT meeting_date_options_meeting_id_fkey,
  ADD CONSTRAINT meeting_date_options_meeting_same_org_fkey FOREIGN KEY (org_id, meeting_id)
    REFERENCES public.meetings(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.meeting_rsvps
  DROP CONSTRAINT meeting_rsvps_date_option_id_fkey,
  DROP CONSTRAINT meeting_rsvps_meeting_id_fkey,
  DROP CONSTRAINT meeting_rsvps_user_id_fkey,
  ADD CONSTRAINT meeting_rsvps_meeting_same_org_fkey FOREIGN KEY (org_id, meeting_id)
    REFERENCES public.meetings(org_id, id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT meeting_rsvps_date_option_same_org_fkey FOREIGN KEY (org_id, date_option_id)
    REFERENCES public.meeting_date_options(org_id, id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT meeting_rsvps_user_same_org_fkey FOREIGN KEY (org_id, user_id)
    REFERENCES public.profiles(org_id, id) ON DELETE CASCADE NOT VALID;

-- A reusable document can be signed independently for each event application.
DROP INDEX public.document_signatures_doc_user_uq;
CREATE UNIQUE INDEX document_signatures_legacy_doc_user_uq
  ON public.document_signatures(document_id, user_id)
  WHERE user_id IS NOT NULL AND event_id IS NULL;
CREATE UNIQUE INDEX document_signatures_event_doc_user_uq
  ON public.document_signatures(org_id, event_id, document_id, user_id)
  WHERE user_id IS NOT NULL AND event_id IS NOT NULL;

-- Rental writes and phase edits both lock the event before the bike asset. An
-- empty event therefore still serializes its date/phase edits with new rentals.
CREATE OR REPLACE FUNCTION public.assert_bike_rental_window_available(
  p_org_id uuid,
  p_event_id uuid,
  p_bike_id uuid,
  p_rental_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  requested_window tstzrange;
BEGIN
  PERFORM 1 FROM public.events
  WHERE org_id = p_org_id AND id = p_event_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event % does not belong to organization %', p_event_id, p_org_id
      USING ERRCODE = '23503', CONSTRAINT = 'bike_rentals_event_same_org_fkey';
  END IF;

  UPDATE public.bike_inventory
  SET reservation_version = reservation_version + 1
  WHERE org_id = p_org_id AND id = p_bike_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bike % does not belong to organization %', p_bike_id, p_org_id
      USING ERRCODE = '23503', CONSTRAINT = 'bike_rentals_bike_same_org_fkey';
  END IF;

  requested_window := public.event_operational_window(p_org_id, p_event_id);
  IF requested_window IS NULL THEN
    RAISE EXCEPTION 'Event % needs dates and a timezone before assigning bike inventory', p_event_id
      USING ERRCODE = '23514', CONSTRAINT = 'bike_rentals_event_window_required';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.bike_rentals existing
    WHERE existing.org_id = p_org_id
      AND existing.bike_id = p_bike_id
      AND existing.event_id IS NOT NULL
      AND existing.id <> p_rental_id
      AND existing.status IN ('pending_waiver', 'pending_payment', 'reserved', 'checked_out')
      AND public.event_operational_window(existing.org_id, existing.event_id) && requested_window
  ) THEN
    RAISE EXCEPTION 'Bike % is already assigned during event %', p_bike_id, p_event_id
      USING ERRCODE = '23P01', CONSTRAINT = 'bike_rentals_event_window_exclusion';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.assert_bike_rental_window_available(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_bike_rental_window_available(uuid, uuid, uuid, uuid) TO service_role;

CREATE FUNCTION public.lock_event_for_bike_phase_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM 1 FROM public.events
    WHERE org_id = OLD.org_id AND id = OLD.event_id
    FOR UPDATE;
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE'
    AND (NEW.org_id, NEW.event_id) IS DISTINCT FROM (OLD.org_id, OLD.event_id) THEN
    PERFORM 1 FROM public.events
    WHERE (org_id, id) IN ((OLD.org_id, OLD.event_id), (NEW.org_id, NEW.event_id))
    ORDER BY org_id, id
    FOR UPDATE;
  ELSE
    PERFORM 1 FROM public.events
    WHERE org_id = NEW.org_id AND id = NEW.event_id
    FOR UPDATE;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.lock_event_for_bike_phase_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_event_for_bike_phase_change() TO service_role;
CREATE TRIGGER event_phases_lock_bike_window
  BEFORE INSERT OR UPDATE OR DELETE ON public.event_phases
  FOR EACH ROW EXECUTE FUNCTION public.lock_event_for_bike_phase_change();
