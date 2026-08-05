-- PLA-1018: semantic embeddings + reciprocal-rank-fusion search for BM data.
--
-- The mirrors stay the source of truth. Embeddings live in a narrow side table
-- and are refreshed asynchronously through their own pgmq queue, so a gateway
-- outage can never block the hourly Burning Man ingest. Search LEFT JOINs the
-- side table and always computes lexical rank, so missing/stale vectors degrade
-- to ranked FTS rather than taking the feature down.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgmq;
CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE TABLE public.bm_embeddings (
  resource text NOT NULL CHECK (resource IN ('camp', 'art', 'event')),
  uid text NOT NULL,
  year integer NOT NULL,
  content_hash text NOT NULL,
  embedding_model text NOT NULL,
  embedding extensions.vector(512) NOT NULL,
  embedded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (resource, uid, year)
);

CREATE INDEX idx_bm_embeddings_resource_year
  ON public.bm_embeddings (resource, year);

ALTER TABLE public.bm_embeddings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bm_embeddings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.bm_embeddings TO service_role;

CREATE TABLE public.bm_embedding_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource text NOT NULL CHECK (resource IN ('camp', 'art', 'event')),
  year integer NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'success', 'failed')),
  rows_embedded integer,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX idx_bm_embedding_runs_latest
  ON public.bm_embedding_runs (resource, year, started_at DESC);

ALTER TABLE public.bm_embedding_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bm_embedding_runs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.bm_embedding_runs TO service_role;

DO $$
DECLARE
  q text;
BEGIN
  FOREACH q IN ARRAY ARRAY['playaos_bm_embed_queue', 'playaos_bm_embed_dlq'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pgmq.meta WHERE queue_name = q) THEN
      PERFORM pgmq.create(q);
    END IF;
  END LOOP;
END $$;

-- Return only rows whose composite input changed or has never been embedded.
-- Events deliberately include their host camp's name and description; this is
-- the semantic equivalent of ADR-067's lexical join and is why embeddings are
-- refreshed after every successful resource sync.
CREATE OR REPLACE FUNCTION public.bm_embedding_candidates(
  p_resource text,
  p_year integer,
  p_embedding_model text,
  p_limit integer DEFAULT 64
)
RETURNS TABLE (uid text, year integer, content text, content_hash text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  WITH documents AS (
    SELECT 'camp'::text AS resource, c.uid, c.year,
           concat_ws(' | ', c.name, 'camp', nullif(c.description, '')) AS content
    FROM public.bm_camps c
    WHERE p_resource = 'camp' AND c.year = p_year

    UNION ALL

    SELECT 'art'::text, a.uid, a.year,
           concat_ws(' | ', a.name, 'art', nullif(a.description, ''))
    FROM public.bm_art a
    WHERE p_resource = 'art' AND a.year = p_year

    UNION ALL

    SELECT 'event'::text, e.uid, e.year,
           concat_ws(
             ' | ',
             e.title,
             e.event_type->>'label',
             nullif(e.description, ''),
             nullif(c.name, ''),
             nullif(c.description, '')
           )
    FROM public.bm_events e
    LEFT JOIN public.bm_camps c
      ON c.uid = e.hosted_by_camp_uid AND c.year = e.year
    WHERE p_resource = 'event' AND e.year = p_year
  ), hashed AS (
    SELECT d.*, encode(sha256(convert_to(d.content, 'UTF8')), 'hex') AS hash
    FROM documents d
  )
  SELECT h.uid, h.year, h.content, h.hash
  FROM hashed h
  LEFT JOIN public.bm_embeddings be
    ON be.resource = h.resource AND be.uid = h.uid AND be.year = h.year
  WHERE be.uid IS NULL
     OR be.content_hash <> h.hash
     OR be.embedding_model <> p_embedding_model
  ORDER BY h.uid
  LIMIT least(greatest(p_limit, 1), 256)
$$;

REVOKE ALL ON FUNCTION public.bm_embedding_candidates(text, integer, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bm_embedding_candidates(text, integer, text, integer) TO service_role;

-- One shared ranking function backs portal, REST, and MCP through listBm*().
-- Exact cosine scans are intentional at the current ~4k-row/year scale; no ANN
-- index means there is no recall tuning or index rebuild lifecycle to operate.
CREATE OR REPLACE FUNCTION public.search_bm_hybrid(
  p_resource text,
  p_year integer,
  p_query text,
  p_query_embedding extensions.vector(512),
  p_embedding_model text
)
RETURNS TABLE (uid text, year integer, score double precision)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
  WITH query AS (
    SELECT websearch_to_tsquery('english', p_query) AS tsq
  ), documents AS (
    SELECT 'camp'::text AS resource, c.uid, c.year,
           CASE WHEN c.search_vector @@ q.tsq
             THEN ts_rank_cd(c.search_vector, q.tsq)::double precision
           END AS lexical_score,
           be.embedding
    FROM public.bm_camps c
    CROSS JOIN query q
    LEFT JOIN public.bm_embeddings be
      ON be.resource = 'camp' AND be.uid = c.uid AND be.year = c.year
     AND be.embedding_model = p_embedding_model
    WHERE p_resource = 'camp' AND c.year = p_year

    UNION ALL

    SELECT 'art'::text, a.uid, a.year,
           CASE WHEN a.search_vector @@ q.tsq
             THEN ts_rank_cd(a.search_vector, q.tsq)::double precision
           END,
           be.embedding
    FROM public.bm_art a
    CROSS JOIN query q
    LEFT JOIN public.bm_embeddings be
      ON be.resource = 'art' AND be.uid = a.uid AND be.year = a.year
     AND be.embedding_model = p_embedding_model
    WHERE p_resource = 'art' AND a.year = p_year

    UNION ALL

    SELECT 'event'::text, e.uid, e.year,
           CASE WHEN e.search_vector @@ q.tsq OR c.search_vector @@ q.tsq
             THEN greatest(
               ts_rank_cd(e.search_vector, q.tsq),
               coalesce(ts_rank_cd(c.search_vector, q.tsq), 0)
             )::double precision
           END,
           be.embedding
    FROM public.bm_events e
    CROSS JOIN query q
    LEFT JOIN public.bm_camps c
      ON c.uid = e.hosted_by_camp_uid AND c.year = e.year
    LEFT JOIN public.bm_embeddings be
      ON be.resource = 'event' AND be.uid = e.uid AND be.year = e.year
     AND be.embedding_model = p_embedding_model
    WHERE p_resource = 'event' AND e.year = p_year
  ), lexical AS (
    SELECT d.uid, d.year,
           row_number() OVER (ORDER BY d.lexical_score DESC, d.uid) AS rank
    FROM documents d
    WHERE d.lexical_score IS NOT NULL
  ), semantic AS (
    SELECT d.uid, d.year,
           row_number() OVER (ORDER BY d.embedding <=> p_query_embedding, d.uid) AS rank
    FROM documents d
    WHERE p_query_embedding IS NOT NULL AND d.embedding IS NOT NULL
  )
  SELECT coalesce(l.uid, s.uid), coalesce(l.year, s.year),
         coalesce(1.0 / (50 + l.rank), 0) + coalesce(1.0 / (50 + s.rank), 0)
  FROM lexical l
  FULL OUTER JOIN semantic s USING (uid, year)
  ORDER BY 3 DESC, 1
$$;

REVOKE ALL ON FUNCTION public.search_bm_hybrid(text, integer, text, extensions.vector, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_bm_hybrid(text, integer, text, extensions.vector, text) TO service_role;

CREATE OR REPLACE FUNCTION public.enqueue_bm_embedding_job(p_resource text, p_year integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pgmq
AS $$
BEGIN
  IF p_resource NOT IN ('camp', 'art', 'event') THEN
    RAISE EXCEPTION 'Unknown BM resource: %', p_resource;
  END IF;

  PERFORM pgmq.send(
    'playaos_bm_embed_queue',
    jsonb_build_object('type', 'bm_embed', 'resource', p_resource, 'year', p_year, 'retryCount', 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_bm_embedding_job(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enqueue_bm_embedding_job(text, integer) TO service_role;

-- Backfill every mirrored resource-year already present when this migration lands.
DO $$
DECLARE
  row record;
BEGIN
  FOR row IN
    SELECT 'camp'::text AS resource, year FROM public.bm_camps GROUP BY year
    UNION ALL SELECT 'art', year FROM public.bm_art GROUP BY year
    UNION ALL SELECT 'event', year FROM public.bm_events GROUP BY year
  LOOP
    PERFORM public.enqueue_bm_embedding_job(row.resource, row.year);
  END LOOP;
END $$;

SELECT cron.unschedule('process-bm_embed')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-bm_embed');

SELECT cron.schedule(
  'process-bm_embed',
  '* * * * *',
  $$SELECT public._invoke_queue_worker('bm_embed')$$
);
