# Runbook — pgvector AI search (PLA-348)

## Status

| Item | State |
|------|--------|
| Extension | `vector` in schema `extensions` (PLA-1018 BM hybrid search) |
| Production table | `public.bm_embeddings` with `extensions.vector(512)` + HNSW |
| Member embeddings | Not yet — product deferred until member semantic search is scheduled |

## Enable (already in migrations)

```sql
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
```

## Existing usage

- Burning Man camps/art/events: `bm_embeddings` + RRF search in MCP tools.
- Embedding pipeline: workers + gateway (see PLA-1018/1034/1035).

## Adding member semantic search later

1. Add `profiles.embedding extensions.vector(N)` (pick model dim).
2. `CREATE INDEX … USING hnsw (embedding vector_cosine_ops)`.
3. Generate on profile create/update via workers.
4. Endpoint: embed query → `ORDER BY embedding <=> $1 LIMIT k`.

Do **not** add 1536-d columns until the product path is funded — BM already
exercises the extension path.
