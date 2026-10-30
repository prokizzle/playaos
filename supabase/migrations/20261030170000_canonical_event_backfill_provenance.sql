-- ADR-128 / playa-0i3qp.10.1: typed legacy evidence and deterministic mapping ledger.
-- This migration expands schema only. The backfill runner is explicit and separately rehearsed.
SET lock_timeout = '2s';
SET statement_timeout = '10min';

ALTER TABLE public.camp_participation_details
  ADD COLUMN ticket_notes text,
  ADD COLUMN has_will_call_ticket boolean,
  ADD COLUMN bike_type_preference text,
  ADD COLUMN cook_or_clean_preference text,
  ADD COLUMN arrival_time text,
  ADD COLUMN build_arrival_date date,
  ADD COLUMN burner_bus_arrival_date date,
  ADD COLUMN burner_bus_arrival_time text,
  ADD COLUMN burner_air_arrival_date date,
  ADD COLUMN burner_air_arrival_time text,
  ADD COLUMN private_plane_arrival_date date,
  ADD COLUMN private_plane_arrival_time text,
  ADD COLUMN departure_time text,
  ADD COLUMN departure_transport_mode public.transport_mode,
  ADD COLUMN burner_bus_departure_date date,
  ADD COLUMN burner_bus_departure_time text,
  ADD COLUMN burner_air_departure_date date,
  ADD COLUMN burner_air_departure_time text,
  ADD COLUMN private_plane_departure_date date,
  ADD COLUMN private_plane_departure_time text,
  ADD COLUMN shelter_wizard_done boolean;

CREATE TABLE public.event_migration_mappings (
  source_table text NOT NULL,
  source_key text NOT NULL,
  org_id uuid NOT NULL REFERENCES public.organizations(id),
  target_table text NOT NULL CHECK (target_table IN ('events', 'event_participations')),
  target_event_id uuid,
  target_participation_event_id uuid,
  target_participation_id uuid,
  status text NOT NULL CHECK (status IN ('mapped', 'unresolved', 'excluded')),
  blocking_reason text,
  source_fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_table, org_id, source_key),
  FOREIGN KEY (org_id, target_event_id) REFERENCES public.events(org_id, id),
  FOREIGN KEY (org_id, target_participation_event_id, target_participation_id) REFERENCES public.event_participations(org_id, event_id, id)
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT event_migration_mappings_blocker_check CHECK (
    (status IN ('unresolved', 'excluded') AND blocking_reason IS NOT NULL)
    OR (status = 'mapped' AND blocking_reason IS NULL)
  ),
  CONSTRAINT event_migration_mappings_target_check CHECK (
    (status IN ('unresolved', 'excluded') AND target_event_id IS NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL)
    OR ((target_table = 'events' AND target_event_id IS NOT NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL)
      OR (target_table = 'event_participations' AND target_event_id IS NULL AND target_participation_event_id IS NOT NULL AND target_participation_id IS NOT NULL))
  )
);
CREATE INDEX event_migration_mappings_org_status_idx ON public.event_migration_mappings(org_id, status);
ALTER TABLE public.event_migration_mappings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_migration_mappings FROM anon, authenticated;
GRANT ALL ON public.event_migration_mappings TO service_role;
CREATE POLICY event_migration_mappings_deny_browser ON public.event_migration_mappings
  FOR ALL TO anon, authenticated USING (public.current_org_id() IS NOT NULL AND false)
  WITH CHECK (public.current_org_id() IS NOT NULL AND false);
COMMENT ON TABLE public.event_migration_mappings IS
  'Deterministic source-to-canonical mapping ledger. Unresolved records block cutover; excluded deleted-account records preserve privacy disposition without blocking; service-role only.';

CREATE TABLE public.legacy_camp_year_details (
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  source_year integer NOT NULL,
  source_status text NOT NULL,
  started_at timestamptz,
  finalized_at timestamptz,
  rolled_from_year integer,
  lessons_learned text,
  source_created_at timestamptz,
  PRIMARY KEY (org_id, event_id),
  FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) ON DELETE CASCADE,
  CHECK (source_status IN ('planning', 'active', 'finalized'))
);
ALTER TABLE public.legacy_camp_year_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.legacy_camp_year_details FROM anon, authenticated;
GRANT SELECT ON public.legacy_camp_year_details TO authenticated;
GRANT ALL ON public.legacy_camp_year_details TO service_role;
CREATE POLICY legacy_camp_year_details_admin_select ON public.legacy_camp_year_details
  FOR SELECT TO authenticated USING (public.current_is_org_admin(org_id));

CREATE TABLE public.work_weekend_event_details (
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  source_year integer NOT NULL,
  source_created_at timestamptz,
  source_updated_at timestamptz,
  source_is_active boolean,
  hero_image_url text,
  tagline text,
  details_markdown text,
  itinerary jsonb NOT NULL DEFAULT '[]'::jsonb,
  packing_list jsonb NOT NULL DEFAULT '[]'::jsonb,
  directions_url text,
  directions_notes text,
  group_chat_url text,
  registration_deadline date,
  available_nights jsonb NOT NULL DEFAULT '[]'::jsonb,
  cost_per_night numeric(10,2),
  airbnb_cost_per_person numeric(10,2),
  food_cost_per_person numeric(10,2),
  PRIMARY KEY (org_id, event_id),
  FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) ON DELETE CASCADE
);
ALTER TABLE public.work_weekend_event_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_weekend_event_details FROM anon, authenticated;
GRANT SELECT ON public.work_weekend_event_details TO authenticated;
GRANT ALL ON public.work_weekend_event_details TO service_role;
CREATE POLICY work_weekend_event_details_select_org_admin ON public.work_weekend_event_details
  FOR SELECT TO authenticated USING (public.current_is_org_admin(org_id));

CREATE TABLE public.work_weekend_participation_details (
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  participation_id uuid NOT NULL,
  nights_attending jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_day_trip_only boolean NOT NULL DEFAULT false,
  owes_food boolean,
  amount_paid numeric(10,2),
  notes text,
  PRIMARY KEY (org_id, event_id, participation_id),
  FOREIGN KEY (org_id, event_id, participation_id)
    REFERENCES public.event_participations(org_id, event_id, id) ON DELETE CASCADE
);
ALTER TABLE public.work_weekend_participation_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_weekend_participation_details FROM anon, authenticated;
GRANT SELECT ON public.work_weekend_participation_details TO authenticated;
GRANT ALL ON public.work_weekend_participation_details TO service_role;
CREATE POLICY work_weekend_participation_details_select_self_or_admin ON public.work_weekend_participation_details
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.event_participations p
      WHERE p.org_id = work_weekend_participation_details.org_id
        AND p.event_id = work_weekend_participation_details.event_id
        AND p.id = work_weekend_participation_details.participation_id
        AND p.profile_id = ANY(public.current_profile_ids_in_org(p.org_id))
    ) OR public.current_is_org_admin(org_id)
  );
