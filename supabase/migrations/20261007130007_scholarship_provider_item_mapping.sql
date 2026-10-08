-- Preserve the exact provider item selected for a tier; never infer it from a title.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE public.givebutter_tier_mappings ADD COLUMN IF NOT EXISTS item_id text;
COMMENT ON COLUMN public.givebutter_tier_mappings.item_id IS 'Provider item targeted by item-scoped one-use scholarship discount codes; nullable until explicitly configured.';
