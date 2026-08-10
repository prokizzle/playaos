-- Opt-in packing-template sources: a caller can join an additional source (currently just
-- 'community', the 285-item Jessie Newburn list) alongside the always-included curated base.
-- See docs/superpowers/specs/2026-08-09-packing-template-sources-design.md.

set lock_timeout = '2s';
set statement_timeout = '60s';

ALTER TABLE public.packing_template_items ADD COLUMN source_list text NOT NULL DEFAULT 'curated';
-- The column above defaults every existing row to 'curated' in the same statement, so there is
-- no pre-existing data for the validation scan to disagree with.
-- squawk-ignore constraint-missing-not-valid
ALTER TABLE public.packing_template_items ADD CONSTRAINT packing_template_items_source_list_check
  CHECK (source_list = ANY (ARRAY['curated','community']::text[]));

CREATE TABLE public.packing_template_source_joins_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supabase_user_id uuid NOT NULL REFERENCES public.global_accounts (id) ON DELETE CASCADE,
  source_list text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT packing_template_source_joins_user_key UNIQUE (supabase_user_id, source_list),
  CONSTRAINT packing_template_source_joins_user_source_list_check CHECK (source_list = ANY (ARRAY['community']::text[]))
);

ALTER TABLE public.packing_template_source_joins_user ENABLE ROW LEVEL SECURITY;
CREATE POLICY packing_template_source_joins_user_write_own ON public.packing_template_source_joins_user
  FOR ALL TO authenticated
  USING (supabase_user_id = current_supabase_user_id())
  WITH CHECK (supabase_user_id = current_supabase_user_id());
