-- PLA-1035: nearest-neighbour lookup over bm_embeddings, backing the
-- playaos_similar_camps / playaos_similar_events MCP tools.
--
-- Replaces the withdrawn D4 graph projection (PLA-1017). That design wanted
-- camp->event->camp Jaccard/PPMI matviews, but bm_events.hosted_by_camp_uid is
-- single-valued, so no event links two camps and the projection was provably
-- empty. Embedding cosine is the workable signal and is already populated.
--
-- Same distance operator and ordering as search_bm_hybrid's semantic leg
-- (`<=>` cosine, tie-broken on uid) so "similar" means the same thing in both
-- surfaces.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.bm_similar_items(
  p_resource text,
  p_year integer,
  p_seed_uid text,
  p_limit integer DEFAULT 10
)
RETURNS TABLE (uid text, score double precision)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
  WITH seed AS (
    SELECT be.embedding
    FROM public.bm_embeddings be
    WHERE be.resource = p_resource AND be.year = p_year AND be.uid = p_seed_uid
  )
  SELECT be.uid,
         -- Cosine distance is 0..2; report similarity so a bigger score is a
         -- better match, which is what a compact card's `score` field implies.
         (1 - (be.embedding <=> s.embedding))::double precision AS score
  FROM public.bm_embeddings be
  CROSS JOIN seed s
  WHERE be.resource = p_resource
    AND be.year = p_year
    -- Never return the seed as its own neighbour.
    AND be.uid <> p_seed_uid
  ORDER BY be.embedding <=> s.embedding, be.uid
  LIMIT least(greatest(p_limit, 1), 50)
$$;

-- An unembedded seed yields zero rows here, which is indistinguishable from
-- "genuinely no neighbours". The caller must not conflate them — that silent
-- ambiguity is what let PLA-1034 go unnoticed for 54 runs — so expose the
-- seed's embedding state as its own cheap check rather than inferring it.
CREATE OR REPLACE FUNCTION public.bm_has_embedding(
  p_resource text,
  p_year integer,
  p_uid text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.bm_embeddings be
    WHERE be.resource = p_resource AND be.year = p_year AND be.uid = p_uid
  )
$$;

REVOKE ALL ON FUNCTION public.bm_similar_items(text, integer, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bm_similar_items(text, integer, text, integer) TO service_role;
REVOKE ALL ON FUNCTION public.bm_has_embedding(text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bm_has_embedding(text, integer, text) TO service_role;
