-- Three-layer packing list: the curated global base, per-owner hides, and unified status.
--
-- packing_template_items has no org_id on purpose. It is the layer every camp and person
-- composes against; a per-org column would recreate the frozen per-org copy that
-- seedDefaultPackingList produced and that this design removes.
--
-- Identity is `slug`, not `id`. The generator rewrites ids on every regeneration, so any
-- hide, override, or status keyed to an id would be orphaned the first time the base is
-- rebuilt. The unique constraint on slug is therefore load-bearing, not hygiene.

set lock_timeout = '2s';
set statement_timeout = '60s';

CREATE TABLE public.packing_template_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL,
  category text NOT NULL,
  name text NOT NULL,
  notes text,
  shelters text[] NOT NULL DEFAULT ARRAY[]::text[],
  qty integer,
  unit text,
  source text,
  contested text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_template_items_slug_key UNIQUE (slug)
);

CREATE INDEX idx_packing_template_category ON public.packing_template_items (category);

-- The base list is public reference data — the marketing site serves it anonymously today
-- via /api/public/packing-list, so SELECT is open and there is no write policy. Writes go
-- through dbAdmin in the seeder.
ALTER TABLE public.packing_template_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY packing_template_items_select_all ON public.packing_template_items FOR SELECT USING (true);

-- Two hide tables rather than one with a nullable owner, so each policy stays a plain
-- equality check. A branching policy over a nullable owner is the shape that produced the
-- deny-all policies behind ADR-061.
CREATE TABLE public.packing_template_hides_org (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_template_hides_org_key UNIQUE (org_id, slug)
);

ALTER TABLE public.packing_template_hides_org ENABLE ROW LEVEL SECURITY;
CREATE POLICY packing_template_hides_org_select ON public.packing_template_hides_org
  FOR ALL TO authenticated
  USING (org_id = current_org_id())
  WITH CHECK (org_id = current_org_id());

CREATE TABLE public.packing_template_hides_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_template_hides_user_key UNIQUE (supabase_user_id, slug)
);

ALTER TABLE public.packing_template_hides_user ENABLE ROW LEVEL SECURITY;
CREATE POLICY packing_template_hides_user_select ON public.packing_template_hides_user
  FOR ALL TO authenticated
  USING (supabase_user_id = current_supabase_user_id())
  WITH CHECK (supabase_user_id = current_supabase_user_id());

-- One status store for all three layers. Camp and personal adds get synthetic slugs
-- ("camp:<uuid>" / "me:<uuid>") so a single key shape covers every item source.
CREATE TABLE public.packing_item_status (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  slug text NOT NULL,
  year integer NOT NULL,
  status text NOT NULL DEFAULT 'need',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_item_status_user_slug_year_key UNIQUE (supabase_user_id, slug, year),
  CONSTRAINT packing_item_status_status_check CHECK (status = ANY (ARRAY['have','need','nope','packed']::text[]))
);

CREATE INDEX idx_packing_item_status_user_year ON public.packing_item_status (supabase_user_id, year);

ALTER TABLE public.packing_item_status ENABLE ROW LEVEL SECURITY;
-- Named _write_own, not _select_own: the grant is FOR ALL, and a name promising
-- read-only on a policy that also permits write is the kind of mismatch a later
-- reader trusts at face value.
CREATE POLICY packing_item_status_write_own ON public.packing_item_status
  FOR ALL TO authenticated
  USING (supabase_user_id = current_supabase_user_id())
  WITH CHECK (supabase_user_id = current_supabase_user_id());

-- Shelter preference for people with no camp assignment to infer from (the marketing
-- dashboard has no org context). Constrained to the same value set as shelters.shelter_type.
ALTER TABLE public.global_accounts ADD COLUMN preferred_shelter text;
-- The column above is brand new in this same migration, so every existing row is already
-- NULL and trivially satisfies the check — there is no pre-existing data for the validation
-- scan to block on.
-- squawk-ignore constraint-missing-not-valid
ALTER TABLE public.global_accounts ADD CONSTRAINT global_accounts_preferred_shelter_check
  CHECK (preferred_shelter IS NULL OR preferred_shelter = ANY (
    ARRAY['rv','shiftpod','tent','hexayurt','other','car','truck','van','trailer']::text[]
  ));

GRANT SELECT ON TABLE public.packing_template_items TO anon, authenticated, service_role;

ALTER TABLE public.packing_list_items ADD COLUMN overrides_slug text;
ALTER TABLE public.personal_items ADD COLUMN overrides_slug text;

-- CONCURRENTLY can't run inside this transactional migration; the lock_timeout set at the
-- top of the file bounds how long a write can be blocked instead.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX idx_packing_list_items_overrides ON public.packing_list_items (overrides_slug);
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX idx_personal_items_overrides ON public.personal_items (overrides_slug);

-- personal_items.status moves to packing_item_status. Carry the existing values across
-- under the current camp year before dropping the column, so nobody loses a checkmark.
INSERT INTO public.packing_item_status (supabase_user_id, slug, year, status)
SELECT pi.supabase_user_id, 'me:' || pi.id::text, EXTRACT(year FROM CURRENT_DATE)::integer, pi.status
FROM public.personal_items pi
ON CONFLICT (supabase_user_id, slug, year) DO NOTHING;

-- Values are migrated into packing_item_status above before the drop; no client reads this
-- column directly (packing-organizer.ts and the resolver were repointed in the same PR).
-- squawk-ignore ban-drop-column
ALTER TABLE public.personal_items DROP COLUMN status;
