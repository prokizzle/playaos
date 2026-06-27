-- M4: public marketplace schema (ported from camp-list to Supabase + Drizzle).
-- listings + listing_images + listing_flags + listing_replies. Full-text search
-- via a native generated tsvector column (Drizzle's official generated-column
-- FTS pattern). Owner = a public.global_accounts row (the gift-layer identity).
-- Public browse is anonymous (RLS SELECT of active listings); posting/moderation
-- is owner-scoped via current_supabase_user_id(). See ADR-044.

set lock_timeout = '2s';
set statement_timeout = '20s';

-- ── listings ──────────────────────────────────────────────────────────────
CREATE TABLE public.listings (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  category      text NOT NULL,
  subcategory   text,
  title         text NOT NULL,
  body          text NOT NULL,
  price         integer,
  location      text,
  reply_email   citext NOT NULL,
  status        text NOT NULL DEFAULT 'active',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(body, '')), 'B')
  ) STORED,
  CONSTRAINT listings_title_check CHECK (char_length(title) <= 100),
  CONSTRAINT listings_body_check CHECK (char_length(body) <= 5000),
  CONSTRAINT listings_category_check CHECK (category = ANY (ARRAY[
    'for_sale','free','wanted','services','gigs','housing','lost_found','rides','community','missed_connections'
  ]::text[])),
  CONSTRAINT listings_status_check CHECK (status = ANY (ARRAY['active','removed']::text[]))
);

ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;

-- squawk-ignore require-concurrent-index-creation
CREATE INDEX idx_listings_search ON public.listings USING gin (search_vector);
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX idx_listings_active_created ON public.listings (created_at DESC) WHERE status = 'active';

-- Public browse: anyone (anon + authenticated) reads ACTIVE listings.
CREATE POLICY listings_select_active ON public.listings FOR SELECT USING (status = 'active');
-- Owners also read their OWN listings regardless of status (so they can manage
-- removed listings, and so the EXISTS subqueries in the listing_images /
-- listing_replies policies still see the parent row once a listing is removed).
-- Permissive policies are OR-ed, so this widens SELECT without exposing others'
-- non-active rows.
CREATE POLICY listings_select_own ON public.listings FOR SELECT TO authenticated
  USING (user_id = public.current_supabase_user_id());
-- Owner posts + manages their own listings (gift-layer identity = global account id = auth uid).
CREATE POLICY listings_insert_own ON public.listings FOR INSERT TO authenticated
  WITH CHECK (user_id = public.current_supabase_user_id());
CREATE POLICY listings_update_own ON public.listings FOR UPDATE TO authenticated
  USING (user_id = public.current_supabase_user_id())
  WITH CHECK (user_id = public.current_supabase_user_id());
CREATE POLICY listings_delete_own ON public.listings FOR DELETE TO authenticated
  USING (user_id = public.current_supabase_user_id());

-- reply_email is contact PII. RLS is row-level (it can't hide a column), and
-- listings_select_active exposes the whole row to anon — so without this,
-- anyone with the anon key could harvest emails. Column-level privileges
-- complement the row policies: anon + authenticated can SELECT every column
-- EXCEPT reply_email; the reply flow reads reply_email via the privileged
-- service role (RLS-bypass). INSERT/UPDATE privileges are untouched, so owners
-- still write their own reply_email.
REVOKE SELECT ON public.listings FROM anon, authenticated;
GRANT SELECT (
  id, user_id, category, subcategory, title, body, price, location, status, created_at, updated_at, search_vector
) ON public.listings TO anon, authenticated;

DROP TRIGGER IF EXISTS handle_updated_at ON public.listings;
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);

-- ── listing_images ────────────────────────────────────────────────────────
CREATE TABLE public.listing_images (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id   uuid NOT NULL REFERENCES public.listings (id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  position     integer NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT listing_images_position_check CHECK (position >= 1 AND position <= 6),
  CONSTRAINT listing_images_listing_id_position_key UNIQUE (listing_id, position)
);

ALTER TABLE public.listing_images ENABLE ROW LEVEL SECURITY;

-- squawk-ignore require-concurrent-index-creation
CREATE INDEX idx_listing_images_listing ON public.listing_images (listing_id);

-- Images of active listings are publicly readable; the listing owner manages them.
CREATE POLICY listing_images_select ON public.listing_images FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id AND l.status = 'active'));
CREATE POLICY listing_images_write_own ON public.listing_images FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id AND l.user_id = public.current_supabase_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id AND l.user_id = public.current_supabase_user_id()));

-- ── listing_flags (moderation) ──────────────────────────────────────────────
CREATE TABLE public.listing_flags (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id  uuid NOT NULL REFERENCES public.listings (id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  reason      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT listing_flags_listing_id_user_id_key UNIQUE (listing_id, user_id),
  CONSTRAINT listing_flags_reason_check CHECK (reason = ANY (ARRAY['spam','prohibited','other']::text[]))
);

ALTER TABLE public.listing_flags ENABLE ROW LEVEL SECURITY;

-- A user files + reads their own flags. The moderation queue reads via the
-- privileged (RLS-bypassing) client (ADR-013).
CREATE POLICY listing_flags_insert_own ON public.listing_flags FOR INSERT TO authenticated
  WITH CHECK (user_id = public.current_supabase_user_id());
CREATE POLICY listing_flags_select_own ON public.listing_flags FOR SELECT TO authenticated
  USING (user_id = public.current_supabase_user_id());

-- ── listing_replies (contact events) ────────────────────────────────────────
CREATE TABLE public.listing_replies (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id   uuid NOT NULL REFERENCES public.listings (id) ON DELETE CASCADE,
  from_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  sent_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.listing_replies ENABLE ROW LEVEL SECURITY;

-- squawk-ignore require-concurrent-index-creation
CREATE INDEX idx_listing_replies_listing ON public.listing_replies (listing_id);

-- The sender reads their own replies; the listing owner reads replies to their listing.
CREATE POLICY listing_replies_insert_own ON public.listing_replies FOR INSERT TO authenticated
  WITH CHECK (from_user_id = public.current_supabase_user_id());
CREATE POLICY listing_replies_select ON public.listing_replies FOR SELECT TO authenticated
  USING (
    from_user_id = public.current_supabase_user_id()
    OR EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id AND l.user_id = public.current_supabase_user_id())
  );
