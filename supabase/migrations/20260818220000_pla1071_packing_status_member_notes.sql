-- PLA-1071: member notes live on packing_item_status; carry portal packing
-- statuses and custom items into the composed stores.
--
-- Does NOT drop member_packing_items / member_custom_packing_items. Those stay
-- until the portal has run on this path in production (see issue AC).

SET lock_timeout = '2s';
SET statement_timeout = '60s';

ALTER TABLE public.packing_item_status
  ADD COLUMN IF NOT EXISTS member_notes text;

-- Custom portal items become personal-layer adds (slug me:<uuid>). Keep the
-- same uuid so status rows key stably.
INSERT INTO public.personal_items (id, supabase_user_id, name, category, notes, qty, created_at)
SELECT
  mcpi.id,
  p.supabase_user_id,
  mcpi.name,
  COALESCE(plc.name, 'Personal'),
  mcpi.notes,
  1,
  COALESCE(mcpi.created_at, now())
FROM public.member_custom_packing_items mcpi
INNER JOIN public.profiles p
  ON p.id = mcpi.user_id AND p.org_id = mcpi.org_id
LEFT JOIN public.packing_list_categories plc
  ON plc.id = mcpi.category_id
WHERE p.supabase_user_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.global_accounts ga WHERE ga.id = p.supabase_user_id)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.packing_item_status (supabase_user_id, slug, year, status)
SELECT
  p.supabase_user_id,
  'me:' || mcpi.id::text,
  mcpi.year,
  CASE WHEN mcpi.status = 'review' THEN 'need' ELSE mcpi.status END
FROM public.member_custom_packing_items mcpi
INNER JOIN public.profiles p
  ON p.id = mcpi.user_id AND p.org_id = mcpi.org_id
WHERE p.supabase_user_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.global_accounts ga WHERE ga.id = p.supabase_user_id)
ON CONFLICT ON CONSTRAINT packing_item_status_user_slug_year_key DO NOTHING;

-- Camp-list checkoffs: slug is the override target when set, otherwise camp:<item uuid>.
INSERT INTO public.packing_item_status (supabase_user_id, slug, year, status, member_notes)
SELECT
  p.supabase_user_id,
  COALESCE(NULLIF(pli.overrides_slug, ''), 'camp:' || pli.id::text),
  mpi.year,
  CASE WHEN mpi.status = 'review' THEN 'need' ELSE mpi.status END,
  mpi.member_notes
FROM public.member_packing_items mpi
INNER JOIN public.packing_list_items pli ON pli.id = mpi.item_id
INNER JOIN public.profiles p
  ON p.id = mpi.user_id AND p.org_id = mpi.org_id
WHERE p.supabase_user_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.global_accounts ga WHERE ga.id = p.supabase_user_id)
ON CONFLICT ON CONSTRAINT packing_item_status_user_slug_year_key DO UPDATE
  SET member_notes = COALESCE(packing_item_status.member_notes, EXCLUDED.member_notes);
