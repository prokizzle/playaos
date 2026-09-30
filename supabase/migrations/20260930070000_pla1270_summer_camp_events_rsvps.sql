-- PLA-1270: summer-camp (work-weekend) events + member RSVPs.
--
-- Ports the Waffles `summer_camp_events` / `summer_camp_rsvps` shape (00050 +
-- 00097) with PlayaOS multi-tenancy (org-scoped) and camel-free snake_case
-- columns. Members read the org's active events and manage their own RSVP;
-- admins read/manage all. Contracts (status machine, capacity) already live in
-- packages/portal-data/src/contracts/summer-camp.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.summer_camp_events (
  id                       uuid        PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  org_id                   uuid        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name                     text        NOT NULL,
  year                     integer     NOT NULL,
  start_date               date        NOT NULL,
  end_date                 date        NOT NULL,
  location                 text,
  description              text,
  max_attendees            integer,
  is_active                boolean     NOT NULL DEFAULT true,
  hero_image_url           text,
  tagline                  text,
  details_markdown         text,
  itinerary                jsonb       NOT NULL DEFAULT '[]'::jsonb,
  packing_list             jsonb       NOT NULL DEFAULT '[]'::jsonb,
  directions_url           text,
  directions_notes         text,
  group_chat_url           text,
  registration_deadline    date,
  available_nights         jsonb       NOT NULL DEFAULT '[]'::jsonb,
  cost_per_night           numeric(10,2),
  airbnb_cost_per_person   numeric(10,2),
  food_cost_per_person     numeric(10,2),
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT summer_camp_events_org_year_key UNIQUE (org_id, year),
  CONSTRAINT summer_camp_events_dates_check CHECK (start_date <= end_date),
  CONSTRAINT summer_camp_events_max_attendees_check CHECK (max_attendees IS NULL OR max_attendees > 0)
);

COMMENT ON TABLE public.summer_camp_events IS
  'Summer-camp / work-weekend events (PLA-1270). One active event per org-year.';

CREATE TABLE IF NOT EXISTS public.summer_camp_rsvps (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  org_id               uuid        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id              uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_id             uuid        NOT NULL REFERENCES public.summer_camp_events(id) ON DELETE CASCADE,
  status               text        NOT NULL DEFAULT 'pending',
  nights_attending     jsonb       NOT NULL DEFAULT '[]'::jsonb,
  is_day_trip_only     boolean     NOT NULL DEFAULT false,
  dietary_restrictions text,
  owes_food            boolean     NOT NULL DEFAULT true,
  amount_paid          numeric(10,2) NOT NULL DEFAULT 0,
  notes                text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT summer_camp_rsvps_status_check CHECK (status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'cancelled'::text])),
  CONSTRAINT summer_camp_rsvps_event_user_key UNIQUE (event_id, user_id)
);

COMMENT ON TABLE public.summer_camp_rsvps IS
  'Per-member summer-camp RSVP (PLA-1270). Status machine + capacity enforced in portal-data contracts.';
COMMENT ON COLUMN public.summer_camp_rsvps.nights_attending IS
  'JSONB array of date strings the member stays overnight (Waffles parity).';

CREATE INDEX IF NOT EXISTS idx_summer_camp_events_org_active
  ON public.summer_camp_events (org_id, is_active);
CREATE INDEX IF NOT EXISTS idx_summer_camp_rsvps_org_event
  ON public.summer_camp_rsvps (org_id, event_id);
CREATE INDEX IF NOT EXISTS idx_summer_camp_rsvps_org_user
  ON public.summer_camp_rsvps (org_id, user_id);

-- Auto-maintain updated_at (moddatetime extension enabled in 20260508021458).
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.summer_camp_events
  FOR EACH ROW EXECUTE FUNCTION moddatetime('updated_at');
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.summer_camp_rsvps
  FOR EACH ROW EXECUTE FUNCTION moddatetime('updated_at');

ALTER TABLE public.summer_camp_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.summer_camp_rsvps ENABLE ROW LEVEL SECURITY;

-- Events: members read the org's active events; admins manage all.
CREATE POLICY summer_camp_events_select_org
  ON public.summer_camp_events
  FOR SELECT TO authenticated
  USING (org_id = public.current_org_id() AND is_active);

CREATE POLICY summer_camp_events_admin_all
  ON public.summer_camp_events
  FOR ALL TO authenticated
  USING (org_id = public.current_org_id() AND public.current_is_org_admin(org_id))
  WITH CHECK (org_id = public.current_org_id() AND public.current_is_org_admin(org_id));

-- RSVPs: members read/write their own row; admins read/manage all.
CREATE POLICY summer_camp_rsvps_select_own_or_admin
  ON public.summer_camp_rsvps
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND (user_id = public.current_profile_id() OR public.current_is_org_admin(org_id))
  );

-- The event must belong to the same org: a bare org check would let a member
-- reference (and leak the existence of) another camp's event by uuid. The check
-- is a SECURITY DEFINER function, not an inline EXISTS, because an inline
-- subquery on `summer_camp_events` is itself RLS-filtered — a member cannot
-- SELECT an inactive event, so an inline EXISTS would block cancelling an RSVP
-- for one (ADR-061: SECURITY DEFINER helper so RLS cannot filter it).
CREATE OR REPLACE FUNCTION public.summer_camp_event_in_org(p_event_id uuid, p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.summer_camp_events e
    WHERE e.id = p_event_id AND e.org_id = p_org_id
  );
$$;

REVOKE ALL ON FUNCTION public.summer_camp_event_in_org(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.summer_camp_event_in_org(uuid, uuid) TO authenticated;
COMMENT ON FUNCTION public.summer_camp_event_in_org(uuid, uuid) IS
  'Whether a summer-camp event belongs to the given org. SECURITY DEFINER so events RLS (is_active) cannot filter it (ADR-061).';

-- A member may only create an RSVP against an OPEN (active) event; the update
-- path deliberately uses the plain in-org check so an RSVP for an event that
-- later goes inactive can still be cancelled.
CREATE OR REPLACE FUNCTION public.summer_camp_event_open_in_org(p_event_id uuid, p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.summer_camp_events e
    WHERE e.id = p_event_id AND e.org_id = p_org_id AND e.is_active
  );
$$;

REVOKE ALL ON FUNCTION public.summer_camp_event_open_in_org(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.summer_camp_event_open_in_org(uuid, uuid) TO authenticated;
COMMENT ON FUNCTION public.summer_camp_event_open_in_org(uuid, uuid) IS
  'Whether a summer-camp event is active and belongs to the org. SECURITY DEFINER (ADR-061).';

CREATE POLICY summer_camp_rsvps_insert_own
  ON public.summer_camp_rsvps
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = public.current_profile_id()
    AND public.summer_camp_event_open_in_org(event_id, org_id)
  );

CREATE POLICY summer_camp_rsvps_update_own
  ON public.summer_camp_rsvps
  FOR UPDATE TO authenticated
  USING (org_id = public.current_org_id() AND user_id = public.current_profile_id())
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = public.current_profile_id()
    AND public.summer_camp_event_in_org(event_id, org_id)
  );

CREATE POLICY summer_camp_rsvps_admin_all
  ON public.summer_camp_rsvps
  FOR ALL TO authenticated
  USING (org_id = public.current_org_id() AND public.current_is_org_admin(org_id))
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_is_org_admin(org_id)
    AND public.summer_camp_event_in_org(event_id, org_id)
  );
