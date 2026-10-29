-- ADR-128: separate organization membership from per-event participation.
-- The composite profile reference requires UNIQUE (org_id, id), even though id is already
-- globally unique: the FK must prove that each participant profile belongs to the same org.
-- This constraint is transactional with the new tables that depend on it. A concurrent index
-- cannot run in Supabase's transactional migration runner, and Postgres has no NOT VALID UNIQUE.
-- Squawk reports both rules for this required tenant-integrity constraint; this migration is
-- explicitly excluded in lint-postgres-migrations.yml for those reasons.
SET lock_timeout = '2s';
-- Building this tenant-integrity unique index scans profiles; allow large production tables time to complete.
SET statement_timeout = '10min';

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_org_id_id_key UNIQUE (org_id, id);

CREATE TABLE public.event_participations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  profile_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attendance_response text,
  arrival_date date,
  departure_date date,
  dietary_restrictions text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CONSTRAINT event_participations_org_event_profile_key UNIQUE (org_id, event_id, profile_id),
  CONSTRAINT event_participations_org_event_id_key UNIQUE (org_id, event_id, id),
  CONSTRAINT event_participations_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id),
  CONSTRAINT event_participations_event_same_org_fkey FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  CONSTRAINT event_participations_profile_same_org_fkey FOREIGN KEY (org_id, profile_id) REFERENCES public.profiles(org_id, id) ON DELETE CASCADE,
  CONSTRAINT event_participations_status_check CHECK (status IN ('pending', 'confirmed', 'waitlisted', 'declined', 'cancelled', 'legacy_unknown')),
  CONSTRAINT event_participations_attendance_response_check CHECK (attendance_response IS NULL OR attendance_response IN ('attending', 'not_attending', 'undecided')),
  CONSTRAINT event_participations_dates_check CHECK (arrival_date IS NULL OR departure_date IS NULL OR arrival_date <= departure_date)
);
CREATE INDEX event_participations_org_event_status_idx ON public.event_participations(org_id, event_id, status);
CREATE INDEX event_participations_org_profile_idx ON public.event_participations(org_id, profile_id);
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.event_participations FOR EACH ROW EXECUTE FUNCTION moddatetime('updated_at');

CREATE TABLE public.camp_participation_details (
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  participation_id uuid NOT NULL,
  is_build_crew boolean,
  is_strike_crew boolean,
  transport_mode public.transport_mode,
  ticket_status public.ticket_status,
  ticket_confirmation_number text,
  vehicle_pass_status public.vehicle_pass_status,
  vehicle_pass_confirmation text,
  wants_bike_rental boolean,
  container_service text,
  container_item_count integer,
  container_shipping_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT camp_participation_details_pkey PRIMARY KEY (org_id, event_id, participation_id),
  CONSTRAINT camp_participation_details_participation_same_event_fkey FOREIGN KEY (org_id, event_id, participation_id) REFERENCES public.event_participations(org_id, event_id, id) ON DELETE CASCADE,
  CONSTRAINT camp_participation_details_container_item_count_check CHECK (container_item_count IS NULL OR container_item_count >= 0)
);
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.camp_participation_details FOR EACH ROW EXECUTE FUNCTION moddatetime('updated_at');

CREATE TABLE public.event_participation_roles (
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  participation_id uuid NOT NULL,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_participation_roles_pkey PRIMARY KEY (org_id, event_id, participation_id, role),
  CONSTRAINT event_participation_roles_participation_same_event_fkey FOREIGN KEY (org_id, event_id, participation_id) REFERENCES public.event_participations(org_id, event_id, id) ON DELETE CASCADE,
  CONSTRAINT event_participation_roles_role_check CHECK (length(btrim(role)) BETWEEN 1 AND 80)
);

ALTER TABLE public.event_participations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.camp_participation_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_participation_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_participations, public.camp_participation_details, public.event_participation_roles FROM anon, authenticated;
GRANT SELECT ON public.event_participations, public.camp_participation_details, public.event_participation_roles TO authenticated;
GRANT ALL ON public.event_participations, public.camp_participation_details, public.event_participation_roles TO service_role;

CREATE POLICY event_participations_select_self_or_admin ON public.event_participations
FOR SELECT TO authenticated USING (
  profile_id = ANY(public.current_profile_ids_in_org(org_id))
  OR public.current_is_org_admin(org_id)
);
CREATE POLICY camp_participation_details_select_self_or_admin ON public.camp_participation_details
FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.event_participations p
    WHERE p.org_id = camp_participation_details.org_id
      AND p.event_id = camp_participation_details.event_id
      AND p.id = camp_participation_details.participation_id
      AND p.profile_id = ANY(public.current_profile_ids_in_org(p.org_id))
  ) OR public.current_is_org_admin(org_id)
);
CREATE POLICY event_participation_roles_select_self_or_admin ON public.event_participation_roles
FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.event_participations p
    WHERE p.org_id = event_participation_roles.org_id
      AND p.event_id = event_participation_roles.event_id
      AND p.id = event_participation_roles.participation_id
      AND p.profile_id = ANY(public.current_profile_ids_in_org(p.org_id))
  ) OR public.current_is_org_admin(org_id)
);

COMMENT ON TABLE public.event_participations IS 'One profile participation per org-owned event. Organization membership and role remain on profiles.';
COMMENT ON TABLE public.camp_participation_details IS 'Optional typed camp/festival logistics; nonprofit event participation does not require these details.';
COMMENT ON TABLE public.event_participation_roles IS 'Event-scoped volunteer/attendee categories; these do not grant organization permissions.';
