-- PLA-883 / PLA-884 / PLA-885 (M6): create the five public-account tables the
-- M6 dashboard queries against. The Drizzle schema (packages/db/src/schema/
-- schema.ts) was edited to add these tables + RLS policies, but no migration was
-- authored — so in production the tables never existed and /dashboard/developer,
-- /dashboard/packing, and /dashboard/packing/organizer 500 with
-- "relation ... does not exist". This migration creates them (mirroring
-- schema.ts) and enables RLS scoped to the gift-layer account.
--
-- Owner columns reference public.global_accounts(id) ON DELETE CASCADE so a
-- deleted account takes its keys, votes, items, and containers with it (personal
-- data is never orphaned). RLS uses public.current_supabase_user_id().

set lock_timeout = '2s';
set statement_timeout = '30s';

-- ── M6.5: personal API keys (pk_user_* Bearer tokens) ──────────────────────
CREATE TABLE public.public_api_keys (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  label            text NOT NULL,
  key_hash         text NOT NULL,
  key_prefix       text NOT NULL,
  scopes           text[] NOT NULL DEFAULT ARRAY[]::text[],
  last_used_at     timestamptz,
  revoked_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT public_api_keys_key_hash_key UNIQUE (key_hash)
);
CREATE INDEX idx_public_api_keys_user ON public.public_api_keys (supabase_user_id);

ALTER TABLE public.public_api_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY public_api_keys_select_own ON public.public_api_keys
  FOR SELECT TO authenticated
  USING (supabase_user_id = public.current_supabase_user_id());
CREATE POLICY public_api_keys_insert_own ON public.public_api_keys
  FOR INSERT TO authenticated
  WITH CHECK (supabase_user_id = public.current_supabase_user_id());
CREATE POLICY public_api_keys_update_own ON public.public_api_keys
  FOR UPDATE TO authenticated
  USING (supabase_user_id = public.current_supabase_user_id())
  WITH CHECK (supabase_user_id = public.current_supabase_user_id());

-- ── M6.6: crowdsourced packing catalog + per-user votes ────────────────────
CREATE TABLE public.packing_catalog_items (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submitter_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  name         text NOT NULL,
  category     text NOT NULL,
  tags         text[] NOT NULL DEFAULT ARRAY[]::text[],
  description  text,
  default_qty  integer NOT NULL DEFAULT 1,
  unit         text,
  vote_score   integer NOT NULL DEFAULT 0,
  status       text NOT NULL DEFAULT 'active',
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_catalog_status_check CHECK (status = ANY (ARRAY['active','removed']::text[]))
);
CREATE INDEX idx_packing_catalog_category ON public.packing_catalog_items (category);
CREATE INDEX idx_packing_catalog_score ON public.packing_catalog_items (vote_score DESC);

ALTER TABLE public.packing_catalog_items ENABLE ROW LEVEL SECURITY;

-- Public (anon + authenticated) read of the active catalog; only the submitter
-- (an authenticated account) may insert. vote_score is maintained server-side.
CREATE POLICY packing_catalog_select ON public.packing_catalog_items
  FOR SELECT
  USING (status = 'active');
CREATE POLICY packing_catalog_insert_own ON public.packing_catalog_items
  FOR INSERT TO authenticated
  WITH CHECK (submitter_id = public.current_supabase_user_id());

CREATE TABLE public.packing_catalog_votes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  catalog_item_id  uuid NOT NULL REFERENCES public.packing_catalog_items (id) ON DELETE CASCADE,
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  value            integer NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_catalog_votes_item_user_key UNIQUE (catalog_item_id, supabase_user_id),
  CONSTRAINT packing_catalog_votes_value_check CHECK (value = 1 OR value = -1)
);

ALTER TABLE public.packing_catalog_votes ENABLE ROW LEVEL SECURITY;

CREATE POLICY packing_catalog_votes_insert_own ON public.packing_catalog_votes
  FOR INSERT TO authenticated
  WITH CHECK (supabase_user_id = public.current_supabase_user_id());
CREATE POLICY packing_catalog_votes_update_own ON public.packing_catalog_votes
  FOR UPDATE TO authenticated
  USING (supabase_user_id = public.current_supabase_user_id())
  WITH CHECK (supabase_user_id = public.current_supabase_user_id());

-- ── M6.7: personal packing — containers + items ────────────────────────────
-- containers first (personal_items.container_id references it).
CREATE TABLE public.containers (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  name             text NOT NULL,
  type             text NOT NULL DEFAULT 'other',
  size             text,
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT containers_type_check CHECK (type = ANY (ARRAY['hdx_tote','suitcase','box','bag','other']::text[]))
);
CREATE INDEX idx_containers_user ON public.containers (supabase_user_id);

ALTER TABLE public.containers ENABLE ROW LEVEL SECURITY;

CREATE POLICY containers_select_own ON public.containers
  FOR SELECT TO authenticated
  USING (supabase_user_id = public.current_supabase_user_id());
CREATE POLICY containers_insert_own ON public.containers
  FOR INSERT TO authenticated
  WITH CHECK (supabase_user_id = public.current_supabase_user_id());
CREATE POLICY containers_update_own ON public.containers
  FOR UPDATE TO authenticated
  USING (supabase_user_id = public.current_supabase_user_id())
  WITH CHECK (supabase_user_id = public.current_supabase_user_id());
CREATE POLICY containers_delete_own ON public.containers
  FOR DELETE TO authenticated
  USING (supabase_user_id = public.current_supabase_user_id());

CREATE TABLE public.personal_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  catalog_item_id  uuid REFERENCES public.packing_catalog_items (id) ON DELETE SET NULL,
  name             text NOT NULL,
  category         text NOT NULL,
  tags             text[] NOT NULL DEFAULT ARRAY[]::text[],
  qty              integer NOT NULL DEFAULT 1,
  unit             text,
  status           text NOT NULL DEFAULT 'need',
  container_id     uuid REFERENCES public.containers (id) ON DELETE SET NULL,
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT personal_items_status_check CHECK (status = ANY (ARRAY['need','have']::text[]))
);
CREATE INDEX idx_personal_items_user ON public.personal_items (supabase_user_id);
CREATE INDEX idx_personal_items_container ON public.personal_items (container_id);

ALTER TABLE public.personal_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY personal_items_select_own ON public.personal_items
  FOR SELECT TO authenticated
  USING (supabase_user_id = public.current_supabase_user_id());
CREATE POLICY personal_items_insert_own ON public.personal_items
  FOR INSERT TO authenticated
  WITH CHECK (supabase_user_id = public.current_supabase_user_id());
CREATE POLICY personal_items_update_own ON public.personal_items
  FOR UPDATE TO authenticated
  USING (supabase_user_id = public.current_supabase_user_id())
  WITH CHECK (supabase_user_id = public.current_supabase_user_id());
CREATE POLICY personal_items_delete_own ON public.personal_items
  FOR DELETE TO authenticated
  USING (supabase_user_id = public.current_supabase_user_id());
