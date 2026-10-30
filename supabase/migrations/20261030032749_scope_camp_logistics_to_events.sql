-- ADR-128 / playa-0i3qp.2.3.2.2: scope event logistics without moving reusable assets.
-- Annual columns remain as provenance until the explicit data/consumer cutover.
-- This transactional contract migration bounds lock waits to 2s; nullable event links leave all
-- legacy rows valid. Composite UNIQUE targets cannot be created concurrently or marked NOT VALID.
-- squawk-ignore-file require-concurrent-index-creation,disallowed-unique-constraint,constraint-missing-not-valid,adding-foreign-key-constraint,ban-drop-not-null
SET lock_timeout = '2s';
SET statement_timeout = '10min';

ALTER TABLE public.shelters
  ADD COLUMN event_id uuid;
ALTER TABLE public.shelter_assignments
  ADD COLUMN event_id uuid;
ALTER TABLE public.shelter_payer_requests
  ADD COLUMN event_id uuid;
ALTER TABLE public.sap_allocations
  ADD COLUMN event_id uuid;
ALTER TABLE public.sap_assignments
  ADD COLUMN event_id uuid;
ALTER TABLE public.sap_day_allocations
  ADD COLUMN event_id uuid;
ALTER TABLE public.bike_rentals
  ADD COLUMN event_id uuid;
ALTER TABLE public.shopping_items
  ADD COLUMN event_id uuid;

-- Event-scoped writes do not inherit a fabricated calendar year. A year remains required only
-- on legacy rows that have not yet been assigned a canonical event.
ALTER TABLE public.shelters
  ALTER COLUMN year DROP NOT NULL,
  ADD CONSTRAINT shelters_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
ALTER TABLE public.shelter_payer_requests
  ALTER COLUMN year DROP NOT NULL,
  DROP CONSTRAINT shelter_payer_requests_camp_year_fk,
  ADD CONSTRAINT shelter_payer_requests_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
ALTER TABLE public.sap_allocations
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT sap_allocations_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
ALTER TABLE public.sap_assignments
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT sap_assignments_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
ALTER TABLE public.sap_day_allocations
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT sap_day_allocations_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
ALTER TABLE public.bike_rentals
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT bike_rentals_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);
ALTER TABLE public.shopping_items
  ALTER COLUMN year DROP NOT NULL,
  ALTER COLUMN year DROP DEFAULT,
  ADD CONSTRAINT shopping_items_legacy_year_required CHECK (event_id IS NOT NULL OR year IS NOT NULL);

-- Same-org composite targets make reusable assets safe to reference from event rows.
ALTER TABLE public.shelters
  ADD CONSTRAINT shelters_org_id_id_key UNIQUE (org_id, id),
  ADD CONSTRAINT shelters_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT shelters_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  ADD CONSTRAINT shelters_owner_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, owner_user_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id);

ALTER TABLE public.bike_types
  ADD CONSTRAINT bike_types_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE public.bike_inventory
  ADD COLUMN reservation_version bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT bike_inventory_org_id_id_key UNIQUE (org_id, id),
  DROP CONSTRAINT bike_inventory_current_renter_id_fkey,
  DROP CONSTRAINT bike_inventory_owner_id_fkey,
  DROP CONSTRAINT bike_inventory_type_id_fkey,
  ADD CONSTRAINT bike_inventory_current_renter_same_org_fkey
    FOREIGN KEY (org_id, current_renter_id) REFERENCES public.profiles(org_id, id),
  ADD CONSTRAINT bike_inventory_owner_same_org_fkey
    FOREIGN KEY (org_id, owner_id) REFERENCES public.profiles(org_id, id),
  ADD CONSTRAINT bike_inventory_type_same_org_fkey
    FOREIGN KEY (org_id, type_id) REFERENCES public.bike_types(org_id, id);
ALTER TABLE public.inventory_items
  ADD CONSTRAINT inventory_items_org_id_id_key UNIQUE (org_id, id);

-- Child placements carry the same event as their parent so event identity is enforceable.
ALTER TABLE public.shelter_assignments
  DROP CONSTRAINT shelter_assignments_shelter_id_fkey,
  DROP CONSTRAINT shelter_assignments_user_id_fkey,
  DROP CONSTRAINT shelter_assignments_shelter_id_user_id_key,
  ADD CONSTRAINT shelter_assignments_shelter_same_org_fkey
    FOREIGN KEY (org_id, shelter_id) REFERENCES public.shelters(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT shelter_assignments_shelter_same_event_fkey
    FOREIGN KEY (org_id, event_id, shelter_id) REFERENCES public.shelters(org_id, event_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT shelter_assignments_user_same_org_fkey
    FOREIGN KEY (org_id, user_id) REFERENCES public.profiles(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT shelter_assignments_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE;
CREATE UNIQUE INDEX shelter_assignments_legacy_shelter_user_key
  ON public.shelter_assignments (shelter_id, user_id) WHERE event_id IS NULL;
CREATE UNIQUE INDEX shelter_assignments_event_shelter_user_key
  ON public.shelter_assignments (org_id, event_id, shelter_id, user_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.shelter_payer_requests
  ADD CONSTRAINT shelter_payer_requests_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id);
ALTER TABLE public.shelter_payer_requests
  DROP CONSTRAINT shelter_payer_requests_members_year_key;
CREATE UNIQUE INDEX shelter_payer_requests_legacy_members_year_key
  ON public.shelter_payer_requests (org_id, requester_id, payer_id, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX shelter_payer_requests_event_members_key
  ON public.shelter_payer_requests (org_id, event_id, requester_id, payer_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.sap_allocations
  ADD CONSTRAINT sap_allocations_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id);
ALTER TABLE public.sap_allocations
  DROP CONSTRAINT sap_allocations_year_key;
CREATE UNIQUE INDEX sap_allocations_legacy_org_year_key
  ON public.sap_allocations (org_id, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX sap_allocations_event_key
  ON public.sap_allocations (org_id, event_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.sap_assignments
  ADD CONSTRAINT sap_assignments_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id);
ALTER TABLE public.sap_assignments
  DROP CONSTRAINT sap_assignments_user_id_year_key,
  DROP CONSTRAINT sap_assignments_user_id_fkey,
  ADD CONSTRAINT sap_assignments_user_same_org_fkey
    FOREIGN KEY (org_id, user_id) REFERENCES public.profiles(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT sap_assignments_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, user_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE;
CREATE UNIQUE INDEX sap_assignments_legacy_user_year_key
  ON public.sap_assignments (org_id, user_id, year) WHERE event_id IS NULL;
CREATE UNIQUE INDEX sap_assignments_event_user_key
  ON public.sap_assignments (org_id, event_id, user_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.sap_day_allocations
  ADD CONSTRAINT sap_day_allocations_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id);
ALTER TABLE public.sap_day_allocations
  DROP CONSTRAINT sap_day_allocations_year_access_date_key;
CREATE UNIQUE INDEX sap_day_allocations_legacy_org_year_date_key
  ON public.sap_day_allocations (org_id, year, access_date) WHERE event_id IS NULL;
CREATE UNIQUE INDEX sap_day_allocations_event_date_key
  ON public.sap_day_allocations (org_id, event_id, access_date) WHERE event_id IS NOT NULL;

ALTER TABLE public.bike_rentals
  DROP CONSTRAINT bike_rentals_bike_id_fkey,
  DROP CONSTRAINT bike_rentals_member_id_fkey,
  DROP CONSTRAINT bike_rentals_type_id_fkey,
  ADD CONSTRAINT bike_rentals_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  ADD CONSTRAINT bike_rentals_bike_same_org_fkey
    FOREIGN KEY (org_id, bike_id) REFERENCES public.bike_inventory(org_id, id),
  ADD CONSTRAINT bike_rentals_member_same_org_fkey
    FOREIGN KEY (org_id, member_id) REFERENCES public.profiles(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT bike_rentals_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, member_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE,
  ADD CONSTRAINT bike_rentals_type_same_org_fkey
    FOREIGN KEY (org_id, type_id) REFERENCES public.bike_types(org_id, id);
CREATE INDEX bike_rentals_org_event_status_idx ON public.bike_rentals (org_id, event_id, status);
CREATE UNIQUE INDEX bike_rentals_active_event_bike_key
  ON public.bike_rentals (org_id, event_id, bike_id)
  WHERE event_id IS NOT NULL AND bike_id IS NOT NULL
    AND status IN ('pending_waiver', 'pending_payment', 'reserved', 'checked_out');

ALTER TABLE public.shopping_items
  DROP CONSTRAINT shopping_items_assignee_id_fkey,
  DROP CONSTRAINT shopping_items_inventory_item_id_fkey,
  ADD CONSTRAINT shopping_items_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  ADD CONSTRAINT shopping_items_assignee_same_org_fkey
    FOREIGN KEY (org_id, assignee_id) REFERENCES public.profiles(org_id, id),
  ADD CONSTRAINT shopping_items_assignee_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, assignee_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id),
  ADD CONSTRAINT shopping_items_inventory_same_org_fkey
    FOREIGN KEY (org_id, inventory_item_id) REFERENCES public.inventory_items(org_id, id);
CREATE INDEX shopping_items_org_event_status_idx ON public.shopping_items (org_id, event_id, status);

-- A bike can be assigned to only one active rental across overlapping events. The asset row
-- version is a write-based serialization point, including under REPEATABLE READ.
CREATE FUNCTION public.event_operational_window(p_org_id uuid, p_event_id uuid)
RETURNS tstzrange
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN e.start_date IS NULL OR e.end_date IS NULL OR e.timezone IS NULL THEN NULL
    ELSE pg_catalog.tstzrange(
      (LEAST(e.start_date, COALESCE(min(p.start_date), e.start_date))::timestamp without time zone AT TIME ZONE e.timezone),
      ((GREATEST(e.end_date, COALESCE(max(p.end_date), e.end_date)) + 1)::timestamp without time zone AT TIME ZONE e.timezone),
      '[)'
    )
  END
  FROM public.events e
  LEFT JOIN public.event_phases p ON p.org_id = e.org_id AND p.event_id = e.id
  WHERE e.org_id = p_org_id AND e.id = p_event_id
  GROUP BY e.start_date, e.end_date, e.timezone;
$$;
REVOKE ALL ON FUNCTION public.event_operational_window(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.assert_bike_rental_window_available(
  p_org_id uuid,
  p_event_id uuid,
  p_bike_id uuid,
  p_rental_id uuid
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  requested_window tstzrange;
BEGIN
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
REVOKE ALL ON FUNCTION public.assert_bike_rental_window_available(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.guard_bike_rental_event_window()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.event_id IS NOT NULL
    AND NEW.bike_id IS NOT NULL
    AND NEW.status IN ('pending_waiver', 'pending_payment', 'reserved', 'checked_out') THEN
    PERFORM public.assert_bike_rental_window_available(NEW.org_id, NEW.event_id, NEW.bike_id, NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_bike_rental_event_window() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bike_rentals_event_window_guard
  BEFORE INSERT OR UPDATE OF org_id, event_id, bike_id, status ON public.bike_rentals
  FOR EACH ROW EXECUTE FUNCTION public.guard_bike_rental_event_window();

CREATE FUNCTION public.revalidate_event_bike_rentals(p_org_id uuid, p_event_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  rental record;
BEGIN
  FOR rental IN
    SELECT id, bike_id
    FROM public.bike_rentals
    WHERE org_id = p_org_id AND event_id = p_event_id
      AND bike_id IS NOT NULL
      AND status IN ('pending_waiver', 'pending_payment', 'reserved', 'checked_out')
    ORDER BY bike_id, id
  LOOP
    PERFORM public.assert_bike_rental_window_available(p_org_id, p_event_id, rental.bike_id, rental.id);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.revalidate_event_bike_rentals(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.revalidate_event_bike_rentals_after_event_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.revalidate_event_bike_rentals(NEW.org_id, NEW.id);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.revalidate_event_bike_rentals_after_event_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER events_bike_rental_window_guard
  AFTER UPDATE OF start_date, end_date, timezone ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.revalidate_event_bike_rentals_after_event_change();

CREATE FUNCTION public.revalidate_event_bike_rentals_after_phase_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM public.revalidate_event_bike_rentals(OLD.org_id, OLD.event_id);
  END IF;
  IF TG_OP <> 'DELETE' AND (TG_OP = 'INSERT' OR (NEW.org_id, NEW.event_id) IS DISTINCT FROM (OLD.org_id, OLD.event_id)) THEN
    PERFORM public.revalidate_event_bike_rentals(NEW.org_id, NEW.event_id);
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.revalidate_event_bike_rentals(NEW.org_id, NEW.event_id);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.revalidate_event_bike_rentals_after_phase_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER event_phases_bike_rental_window_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.event_phases
  FOR EACH ROW EXECUTE FUNCTION public.revalidate_event_bike_rentals_after_phase_change();

COMMENT ON COLUMN public.shelters.event_id IS 'Canonical event placement; year remains provenance until consumer cutover.';
COMMENT ON COLUMN public.bike_rentals.event_id IS 'Canonical event rental; event phases and local timezone define the active booking window.';
COMMENT ON COLUMN public.bike_inventory.reservation_version IS 'Write-based lock token used to serialize overlapping event bike reservations.';
