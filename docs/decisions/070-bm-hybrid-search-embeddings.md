# 070. Burning Man search uses 512-dimensional OpenAI embeddings and RRF

> Runtime discovery superseded by [ADR-118](118-burning-man-mcp-on-demand-cache.md) (2026-10-22). Historical schema/data are retained; this document records the original design.

**Status:** Accepted

**Date:** 2026-08-04

## Context

ADR-067 made Burning Man search correct and indexed, but exact lexical matches do
not answer intent-heavy requests such as “something calm at sunrise” when the
source prose uses different words. PLA-1018 measured candidate embedding models
against representative playa queries. `openai/text-embedding-3-small` at 512
dimensions beat the local `gte-small` and Titan candidates; 1536 dimensions were
effectively tied while tripling storage, and 256 dimensions lost relevance.

Semantic search must not make a public reference-data feature depend on an AI
provider. The BM sync is also an ingest correctness path: embedding quota or
gateway downtime cannot be allowed to fail it.

## Decision

### Model and storage

Use `openai/text-embedding-3-small` at 512 dimensions through Vercel AI Gateway.
Store vectors in the private `bm_embeddings` side table as
`extensions.vector(512)`, keyed by `(resource, uid, year)`. Do not add vector
columns to the public mirror tables. Store the model and a SHA-256 hash of the
composite input so unchanged rows are skipped and a model/input change refreshes
only affected rows.

Event input is `title | event type | description | camp name | camp description`.
Camp and art inputs use the same compact shape with their own name, resource type,
and description. Host-camp text is joined at candidate generation time rather
than denormalized onto events.

### Asynchronous refresh

A successful BM mirror sync enqueues `{ resource, year }` onto a separate
`bm_embed` pgmq queue. The embedding consumer reads up to 64 changed inputs,
batches one Gateway request, upserts the vectors, and enqueues a continuation
when more work may remain. Initial migration backfill uses the same queue.
Embedding enqueue failure is logged but does not change a successful sync run.

### Ranking and degradation

`search_bm_hybrid()` computes a real lexical ordering with `ts_rank_cd` and an
exact cosine ordering over available vectors. It combines their ordinal ranks
with reciprocal rank fusion using `k = 50`:

`score = 1 / (50 + lexical_rank) + 1 / (50 + semantic_rank)`

The function starts from mirror rows and `LEFT JOIN`s embeddings. A live query
embedding failure is caught and instrumented; a null query vector makes the
semantic leg empty, leaving ranked lexical search fully operational. The shared
`listBmEvents`, `listBmArt`, and `listBmCamps` helpers call this function, so
portal, REST, and MCP share identical behavior without signature changes.

No HNSW or IVFFlat index is created. At roughly 4,000 rows per year, an exact scan
is simpler, deterministic, and fast enough. Revisit ANN only after measured query
latency warrants its recall and operations tradeoffs.

## Consequences

- The `vector` extension and an `AI_GATEWAY_API_KEY` Edge Function secret are
  required for semantic refresh. Missing credentials produce failed embedding
  runs/retries/DLQ entries, while user search continues lexically.
- Vercel request paths use Gateway credentials (API key or Vercel OIDC).
  Provider failures emit `bm_query_embedding_failed` structured warnings.
- `bm_embeddings` and `bm_embedding_runs` are service-role-only operational data.
- Changing the input composition, model, or dimensions requires a new ADR and a
  queued re-embed; the content/model checks make that backfill idempotent.
