-- Slug-keyed packing placements: which bag/tote holds an item for a BM year.
-- Couples with packing_item_status (place → packed, unpack → have) in app code.
-- See ADR-074.

SET lock_timeout = '2s';
SET statement_timeout = '60s';

CREATE TABLE public.packing_item_placements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  slug text NOT NULL,
  year integer NOT NULL,
  container_id uuid NOT NULL REFERENCES public.containers (id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_item_placements_user_slug_year_key UNIQUE (supabase_user_id, slug, year)
);

CREATE INDEX idx_packing_item_placements_user_year
  ON public.packing_item_placements (supabase_user_id, year);
CREATE INDEX idx_packing_item_placements_container
  ON public.packing_item_placements (container_id);

ALTER TABLE public.packing_item_placements ENABLE ROW LEVEL SECURITY;

-- Own-row + container must belong to the same account (prevents planting placements on
-- another user's container UUID via the Supabase client).
CREATE POLICY packing_item_placements_write_own ON public.packing_item_placements
  FOR ALL TO authenticated
  USING (
    supabase_user_id = public.current_supabase_user_id()
    AND EXISTS (
      SELECT 1 FROM public.containers c
      WHERE c.id = container_id
        AND c.supabase_user_id = public.current_supabase_user_id()
    )
  )
  WITH CHECK (
    supabase_user_id = public.current_supabase_user_id()
    AND EXISTS (
      SELECT 1 FROM public.containers c
      WHERE c.id = container_id
        AND c.supabase_user_id = public.current_supabase_user_id()
    )
  );

-- Backfill from legacy personal_items.container_id for the current calendar year.
INSERT INTO public.packing_item_placements (supabase_user_id, slug, year, container_id)
SELECT
  pi.supabase_user_id,
  COALESCE(pi.overrides_slug, 'me:' || pi.id::text),
  EXTRACT(YEAR FROM (now() AT TIME ZONE 'UTC'))::integer,
  pi.container_id
FROM public.personal_items pi
WHERE pi.container_id IS NOT NULL
ON CONFLICT (supabase_user_id, slug, year) DO NOTHING;
