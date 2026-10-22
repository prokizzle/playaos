# Decision: Burning Man Search and Embeddings

## Context

Members and MCP tools need reliable search over Burning Man's public camps, art, and events.
Live request-time calls to `api.burningman.org` failed silently when keys were missing or the
upstream was down. Exact lexical search alone misses intent-heavy queries such as "something calm
at sunrise."

## Decision

1. **Ingest into Postgres** as global public reference tables (`bm_camps`, `bm_art`, `bm_events`)
   with no `org_id` — an explicit exception to tenant scoping (ADR-063). Identity is `(uid, year)`.
2. **Lexical search** via composite GIN/`tsvector` columns and year-scoped queries (ADR-067).
3. **Semantic search** via `openai/text-embedding-3-small` at 512 dimensions through Vercel AI
   Gateway, stored in a private `bm_embeddings` side table — not on the public mirror tables
   (ADR-070).
4. **Hybrid ranking** fuses FTS + vector with Reciprocal Rank Fusion in one SQL function
   (`search_bm_hybrid`) so portal, REST, and MCP share the same ranking.
5. **Async embedding refresh** on a separate `bm_embed` queue after mirror sync succeeds —
   embedding downtime must not fail the ingest path.

## Rationale

A local mirror turns "no data" into an auditable sync fact. Public reference data is identical for
every tenant, so `org_id` would invent a scoping relationship that does not exist. Hybrid search
keeps exact matches while recovering intent-style queries. Side-table embeddings keep public
mirror RLS simple and avoid blocking sync on an AI provider.

## Alternatives Considered

- Continue live upstream fetches — rejected after silent empty results in production (PLA-848).
- Add vector columns to public mirror tables — rejected to keep public read policies simple and
  embeddings private.
- Local/smaller embedding models or 1536 dims — measured; 512-dim `text-embedding-3-small` won on
  relevance vs storage (ADR-070).
- ANN indexes (HNSW/IVFFlat) — deferred; at ~4k rows exact scan has perfect recall.

## Outcomes

Hourly mirror sync is live. Hybrid search is wired through `packages/db` list helpers. Claiming a
registry camp (`claimed_by_org_id`) and content-based recommendations remain phased follow-ons.

## Related

- [Decision: Superseding on-demand MCP cache](044-burning-man-mcp-cache.md)

- [Project Intent](../intent/project-intent.md)
- [Feature: Playa Reference Data](../intent/feature-playa-reference-data.md)
- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md)
- [Decision: Multi-Tenancy Model](003-multi-tenancy-model.md)
- [Pattern: Background Queue Work](../knowledge/patterns/background-queue-work.md)
- ADRs: [063](../../docs/decisions/063-public-reference-tables-not-tenant-scoped.md),
  [067](../../docs/decisions/067-bm-full-text-search-composite-gin.md),
  [070](../../docs/decisions/070-bm-hybrid-search-embeddings.md)

## Status
- **Created**: 2026-08-04 (Phase: Intent)
- **Status**: Superseded
- **Note**: Documented from existing implementation

Superseded for runtime discovery by [ADR-118](../../docs/decisions/118-burning-man-mcp-on-demand-cache.md). Imported schema/data are retained; background retirement is deployed separately.
