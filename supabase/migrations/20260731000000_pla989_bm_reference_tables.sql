-- PLA-989: Burning Man public reference data (camps, art, events) + sync observability.
--
-- Foundation for the ingest pipeline (PLA-990). These tables hold a local copy of the
-- Burning Man Public API (https://api.burningman.org, OpenAPI 2.0.0) so MCP and the portal
-- can serve from Postgres instead of a per-request live fetch. See ADR-063.
--
-- Field names and nullability follow the upstream OpenAPI schema exactly (CampModel /
-- ArtModel / EventModel), so a payload maps to a row without translation.
--
-- NOT tenant-scoped: this is global public reference data with no org_id, which is a
-- deliberate exception to the "every table has org_id" rule. See ADR-063.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

-- ─── Camps ────────────────────────────────────────────────────────────────────
-- Officially registered BRC theme camps. Distinct from `organizations` (camps that use
-- PlayaOS); the two are linked only by an explicit, opt-in claim.
CREATE TABLE IF NOT EXISTS public.bm_camps (
  uid               text        NOT NULL,
  year              integer     NOT NULL,
  name              text        NOT NULL,
  description       text,
  hometown          text,
  landmark          text,
  url               text,
  contact_email     text,
  -- "Looking for new campers" upstream. Useful signal on its own: it is the only
  -- machine-readable indication that a camp is recruiting.
  accepting_campers boolean     NOT NULL DEFAULT false,
  -- CampLocationModel: {frontage, intersection, intersection_type, dimensions,
  -- exact_location}. Stored whole — placement is only published close to the event and
  -- the sub-fields are a fixed vocabulary we do not query on yet.
  location          jsonb,
  location_string   text,
  images            jsonb,
  -- Opt-in link to a PlayaOS org. Nullable and unenforced for now; the claiming flow is
  -- PLA-994. ON DELETE SET NULL so removing an org never deletes reference data.
  claimed_by_org_id uuid        REFERENCES public.organizations(id) ON DELETE SET NULL,
  synced_at         timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  -- Camps re-register annually and reuse their uid, so the row identity is (uid, year),
  -- not uid. This is what makes the archive queryable per-year.
  PRIMARY KEY (uid, year)
);

-- ─── Art ──────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.bm_art (
  uid                  text        NOT NULL,
  year                 integer     NOT NULL,
  name                 text        NOT NULL,
  artist               text,
  description          text,
  hometown             text,
  category             text,
  program              text,
  url                  text,
  contact_email        text,
  donation_link        text,
  -- ArtLocationModel: {hour, minute, distance, category, gps_latitude, gps_longitude}.
  -- Art is placed by clock position / GPS, NOT by hosting camp — there is no art->camp
  -- edge upstream, so none is modelled here.
  location             jsonb,
  location_string      text,
  images               jsonb,
  guided_tours         boolean     NOT NULL DEFAULT false,
  self_guided_tour_map boolean     NOT NULL DEFAULT false,
  needs_volunteers     boolean     NOT NULL DEFAULT false,
  synced_at            timestamptz NOT NULL DEFAULT now(),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (uid, year)
);

-- ─── Events ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.bm_events (
  uid                text        NOT NULL,
  year               integer     NOT NULL,
  event_id           integer,
  title              text        NOT NULL,
  slug               text,
  description        text,
  print_description  text,
  -- EventTypeModel is only {label, abbr} — too small to justify its own table.
  event_type         jsonb,
  -- EventOccurrenceModel[]: {start_time, end_time}. An event recurs across the week;
  -- kept as jsonb because every read wants the whole set, never a single occurrence.
  occurrence_set     jsonb       NOT NULL DEFAULT '[]'::jsonb,
  all_day            boolean     NOT NULL DEFAULT false,
  check_location     boolean     NOT NULL DEFAULT false,
  other_location     text,
  url                text,
  contact            text,
  -- The join keys. Upstream documents these as "Camp uid" and "Art uid" respectively
  -- (confirmed from the published OpenAPI schema, not inferred). They are deliberately
  -- SOFT references for now: a hard composite FK would reject an entire event row
  -- whenever BM cites a camp absent from the camp dataset, and we do not yet know how
  -- often that happens. PLA-991 measures the orphan rate across the backfill and adds
  -- the FK only if it is zero.
  hosted_by_camp_uid text,
  located_at_art_uid text,
  synced_at          timestamptz NOT NULL DEFAULT now(),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (uid, year)
);

-- ─── Sync observability ───────────────────────────────────────────────────────
-- The reason this project exists. The previous live-fetch client degraded a missing key,
-- a 401, a network error and a schema mismatch all to an empty array, so a completely
-- unconfigured integration was indistinguishable from a genuinely empty dataset — and
-- stayed that way in production until a user reported it.
--
-- A row is written when a job STARTS (status 'running'), not only on completion: pg_cron's
-- net.http_post is fire-and-forget, so a consumer that dies mid-fetch would otherwise leave
-- no trace and look identical to a job that never fired.
CREATE TABLE IF NOT EXISTS public.bm_sync_runs (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  resource      text        NOT NULL,
  year          integer     NOT NULL,
  status        text        NOT NULL DEFAULT 'running',
  rows_upserted integer,
  http_status   integer,
  error         text,
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  CONSTRAINT bm_sync_runs_resource_check CHECK (resource = ANY (ARRAY['camp', 'art', 'event']::text[])),
  CONSTRAINT bm_sync_runs_status_check   CHECK (status   = ANY (ARRAY['running', 'success', 'failed']::text[]))
);

-- ─── Indexes ──────────────────────────────────────────────────────────────────
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_camps_year ON public.bm_camps (year);
-- Partial: "which camps are recruiting this year" is the query this exists to serve.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_camps_accepting ON public.bm_camps (year) WHERE accepting_campers;
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_art_year ON public.bm_art (year);
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_events_year ON public.bm_events (year);
-- The join columns. Indexed now because both the orphan-rate query in PLA-991 and the
-- joined camp/art names in PLA-992 read through them.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_events_camp ON public.bm_events (hosted_by_camp_uid, year);
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_events_art ON public.bm_events (located_at_art_uid, year);
-- Reading "the latest run for this resource+year" is the health check's hot path.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_sync_runs_latest ON public.bm_sync_runs (resource, year, started_at DESC);

-- ─── RLS ──────────────────────────────────────────────────────────────────────
ALTER TABLE public.bm_camps     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bm_art       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bm_events    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bm_sync_runs ENABLE ROW LEVEL SECURITY;

-- Public reference data: readable by everyone, including anon. No `TO` clause, so the
-- policy applies to every role. Deliberately unconditional — unlike `listings`, there is
-- no per-row visibility concept here; every row is already public on burningman.org.
--
-- Anon read is correct even though the hosted MCP app now requires an account (ADR-062).
-- That ADR gates /mcp specifically and explicitly keeps "the public REST API as the
-- unauthenticated distribution surface for public gift-layer data" — which is
-- GET /api/public/events and /api/public/art (services/api/src/routes/public/playa.ts,
-- mounted with no auth middleware). Do not narrow these to `TO authenticated` on the
-- assumption that account-gated MCP implies account-gated data; it does not.
DROP POLICY IF EXISTS bm_camps_select  ON public.bm_camps;
CREATE POLICY bm_camps_select  ON public.bm_camps  FOR SELECT USING (true);
DROP POLICY IF EXISTS bm_art_select    ON public.bm_art;
CREATE POLICY bm_art_select    ON public.bm_art    FOR SELECT USING (true);
DROP POLICY IF EXISTS bm_events_select ON public.bm_events;
CREATE POLICY bm_events_select ON public.bm_events FOR SELECT USING (true);

-- NO write policies on any of the four tables, and none on bm_sync_runs at all. RLS denies
-- by default, so anon/authenticated get neither writes nor (for sync runs) reads. The
-- ingest consumer writes as the service role, which bypasses RLS entirely. Operational
-- history is not public: it exposes our failure modes and key-configuration state.

-- ─── Column privileges ────────────────────────────────────────────────────────
-- contact_email is PII. RLS is row-level and cannot hide a column, and the SELECT policies
-- above expose whole rows to anon — so without this, anyone holding the publishable key
-- could bulk-harvest camp and artist contact addresses in a single query. Upstream puts
-- these behind an API key; re-publishing them unauthenticated would be strictly worse than
-- the source. Mirrors the listings/reply_email precedent (20260627151621).
--
-- REVOKE ALL, not REVOKE SELECT: Supabase's default privileges grant ALL on newly created
-- tables to anon + authenticated, so revoking only SELECT leaves INSERT/UPDATE/DELETE/
-- REFERENCES in place (verified on a real local stack — anon held INSERT, UPDATE and
-- REFERENCES on every column here). RLS does deny those writes because no write policy
-- exists, but that makes RLS the single control. Dropping the grant too means a future
-- permissive policy cannot silently become a write path.
--
-- Privileged callers (dbAdmin / service role) are unaffected and still read every column.
REVOKE ALL ON public.bm_camps FROM anon, authenticated;
GRANT SELECT (
  uid, year, name, description, hometown, landmark, url, accepting_campers,
  location, location_string, images, claimed_by_org_id, synced_at, created_at, updated_at
) ON public.bm_camps TO anon, authenticated;

REVOKE ALL ON public.bm_art FROM anon, authenticated;
GRANT SELECT (
  uid, year, name, artist, description, hometown, category, program, url, donation_link,
  location, location_string, images, guided_tours, self_guided_tour_map, needs_volunteers,
  synced_at, created_at, updated_at
) ON public.bm_art TO anon, authenticated;

-- `contact` on events is the same class of data (a free-text contact handle upstream).
REVOKE ALL ON public.bm_events FROM anon, authenticated;
GRANT SELECT (
  uid, year, event_id, title, slug, description, print_description, event_type,
  occurrence_set, all_day, check_location, other_location, url,
  hosted_by_camp_uid, located_at_art_uid, synced_at, created_at, updated_at
) ON public.bm_events TO anon, authenticated;

REVOKE ALL ON public.bm_sync_runs FROM anon, authenticated;

-- ─── updated_at triggers ──────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS handle_updated_at ON public.bm_camps;
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.bm_camps
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);
DROP TRIGGER IF EXISTS handle_updated_at ON public.bm_art;
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.bm_art
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);
DROP TRIGGER IF EXISTS handle_updated_at ON public.bm_events;
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.bm_events
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);
