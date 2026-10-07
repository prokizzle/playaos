-- Lowercase `camp:<uuid>` slugs in packing tracking tables so every writer, the delete-by-slug
-- cleanup and the advisory-lock key agree on one spelling (see canonicalPackingSlug).
-- All case variants of one (user, year, slug) key are ranked together and only the most recently
-- updated row survives, whatever its spelling; the survivor is then lowercased. Dropping the losers
-- first keeps the UPDATE from violating the (supabase_user_id, slug, year) unique key.

DELETE FROM public.packing_item_placements p
USING (
  SELECT id,
         row_number() OVER (
           PARTITION BY supabase_user_id, year, lower(slug)
           ORDER BY updated_at DESC NULLS LAST, id DESC
         ) AS rank
  FROM public.packing_item_placements
  WHERE lower(slug) LIKE 'camp:%'
) ranked
WHERE p.id = ranked.id AND ranked.rank > 1;

UPDATE public.packing_item_placements
SET slug = lower(slug)
WHERE lower(slug) LIKE 'camp:%' AND slug <> lower(slug);

DELETE FROM public.packing_item_status s
USING (
  SELECT id,
         row_number() OVER (
           PARTITION BY supabase_user_id, year, lower(slug)
           ORDER BY updated_at DESC NULLS LAST, id DESC
         ) AS rank
  FROM public.packing_item_status
  WHERE lower(slug) LIKE 'camp:%'
) ranked
WHERE s.id = ranked.id AND ranked.rank > 1;

UPDATE public.packing_item_status
SET slug = lower(slug)
WHERE lower(slug) LIKE 'camp:%' AND slug <> lower(slug);
